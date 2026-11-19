/** Questionário de entrada e limite de visitante. */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import type { DB } from "../src/lib/server/db/client.ts";
import { readingEntries, tracks, userPreferences, users, userTracks, works } from "../src/lib/server/db/schema.ts";
import {
  answersToParams,
  loadCandidates,
  parseAnswers,
  readOptions,
  recommend,
  saveOnboarding,
  type Candidate,
  type CandidateItem,
} from "../src/lib/server/onboarding.ts";
import { getTrackPage } from "../src/lib/server/queries/pages.ts";
import { limitCovers, limitTrackForVisitor } from "../src/lib/server/visitor.ts";
import { client, db, inRollback } from "./helpers.ts";

after(() => client.end());

const item = (slug: string, stage: number, o: Partial<CandidateItem> = {}): CandidateItem => ({
  slug, title: slug, coverUrl: `https://capa/${slug}`, stage, isOptional: false, isFiction: false,
  firstPublished: 2000, originalLang: "en", pageCount: 200, difficulty: 2, ...o,
});
const candidate = (slug: string, root: string, items: CandidateItem[]): Candidate => ({
  slug, title: slug, description: null, isPublic: true, root: { slug: root, name: root[0]!.toUpperCase() + root.slice(1) }, items,
});

const filosofia = candidate("filo", "filosofia", [item("f1", 1, { difficulty: 1 }), item("f2", 2), item("f3", 3, { difficulty: 4 })]);
const romance = candidate("rom", "literatura", [
  item("r1", 1, { isFiction: true, originalLang: "pt" }),
  item("r2", 2, { isFiction: true, originalLang: "pt" }),
  item("r3", 2, { isFiction: true, isOptional: true }),
]);

describe("respostas na URL", () => {
  test("aceita só valores conhecidos", () => {
    const a = parseAnswers(new URLSearchParams("interesses=filosofia,<script>&objetivo=hack&nivel=frequente&ritmo=999&lidos=o-estrangeiro,../x"));
    assert.deepEqual(a, { interests: ["filosofia"], goal: null, level: "frequente", pace: null, read: ["o-estrangeiro"] });
  });

  test("ida e volta", () => {
    const a = { interests: ["filosofia", "artes"], goal: "entender" as const, level: "voltando" as const, pace: 120 as const, read: ["a", "b"] };
    assert.deepEqual(parseAnswers(answersToParams(a)), a);
    // checkboxes repetidos também funcionam
    assert.deepEqual(parseAnswers(new URLSearchParams("interesses=a&interesses=b")).interests, ["a", "b"]);
  });
});

describe("recommend", () => {
  const none = { interests: [], goal: null, level: null, pace: null, read: [] };

  test("interesse e objetivo puxam a trilha certa, com os motivos", () => {
    const [first] = recommend([filosofia, romance], { ...none, interests: ["literatura"], goal: "historias" });
    assert.equal(first?.slug, "rom");
    assert.ok(first?.reasons.includes("Você escolheu literatura."));
    assert.ok(first?.reasons.some((r) => r.startsWith("2 dos 2 livros principais são romances")));
  });

  test("livros lidos mudam a etapa inicial e as semanas", () => {
    const [r] = recommend([filosofia], { ...none, pace: 200, read: ["f1"] });
    assert.equal(r?.startStage, 2);
    assert.equal(r?.weeks, 2); // 400 páginas restantes a 200 por semana
    assert.ok(r?.reasons.includes("Você já leu f1: começa na etapa 2."));
  });

  test("trilha quase toda lida cai no ranking", () => {
    const ranked = recommend([filosofia, romance], { ...none, interests: ["filosofia"], read: ["f1", "f2", "f3"] });
    assert.equal(ranked[0]?.slug, "rom");
    assert.ok(ranked[1]?.reasons.includes("Você já leu quase tudo desta trilha."));
  });

  test("nível: quem está voltando a ler recebe a trilha introdutória", () => {
    const easy = candidate("facil", "x", [item("e1", 1, { difficulty: 1 }), item("e2", 2, { difficulty: 1 })]);
    const hard = candidate("dificil", "x", [item("h1", 1, { difficulty: 5 }), item("h2", 2, { difficulty: 5 })]);
    assert.equal(recommend([hard, easy], { ...none, level: "voltando" })[0]?.slug, "facil");
    assert.equal(recommend([hard, easy], { ...none, level: "experiente" })[0]?.slug, "dificil");
  });

  test("opções de livros lidos: etapas 1 e 2 dos interesses, sem opcionais", () => {
    assert.deepEqual(readOptions([filosofia, romance], ["literatura"]).map((b) => b.slug), ["r1", "r2"]);
  });
});

describe("visitante", () => {
  test("vê só os 2 primeiros livros; o resto vira contagem por etapa", async () => {
    const track = (await getTrackPage(db, "estoicismo-do-zero", null))!;
    const v = limitTrackForVisitor(track);
    const shown = v.stages.flatMap((s) => s.items);
    assert.equal(shown.length, 2);
    assert.deepEqual(shown.map((i) => i.slug), track.stages[0]!.items.slice(0, 2).map((i) => i.slug));
    const total = track.stages.flatMap((s) => s.items).length;
    assert.equal(v.hiddenTotal, total - 2);
    assert.equal(v.hidden.reduce((n, h) => n + h.count, 0), total - 2);
    // nenhum título escondido vai junto
    const json = JSON.stringify(v);
    for (const s of track.stages.slice(1)) for (const i of s.items) assert.ok(!json.includes(i.title), i.title);
  });

  test("capas", () => {
    assert.deepEqual(limitCovers(["a", "b", "c"], false), { covers: ["a", "b"], hidden: 1 });
    assert.deepEqual(limitCovers(["a", "b", "c"], true), { covers: ["a", "b", "c"], hidden: 0 });
  });
});

describe("loadCandidates e saveOnboarding", () => {
  test("só trilhas publicadas, a menos que rascunhos sejam pedidos", () =>
    inRollback(async (tx) => {
      const [t] = await tx.select().from(tracks).where(eq(tracks.slug, "estoicismo-do-zero"));
      await tx.update(tracks).set({ isPublic: false }).where(eq(tracks.id, t!.id));
      assert.equal((await loadCandidates(tx, { drafts: false })).length, 0);
      const [c] = await loadCandidates(tx, { drafts: true });
      assert.equal(c?.root.slug, "filosofia");
      assert.equal(c?.items.length, 12);
    }));

  test("grava preferências, ritmo, lidos e trilha, sem sobrescrever a estante", () =>
    inRollback(async (tx) => {
      const [ana] = await tx.select().from(users).where(eq(users.username, "ana"));
      const [t] = await tx.select().from(tracks).where(eq(tracks.slug, "estoicismo-do-zero"));
      const answers = { interests: ["filosofia"], goal: "entender" as const, level: "frequente" as const, pace: 200 as const, read: ["meditacoes", "licoes-de-estoicismo"] };
      await saveOnboarding(tx as unknown as DB, ana!.id, answers, t!.id);

      const [prefs] = await tx.select().from(userPreferences).where(eq(userPreferences.userId, ana!.id));
      assert.deepEqual(prefs?.interests, ["filosofia"]);
      assert.equal(prefs?.goal, "entender");
      assert.equal((await tx.select().from(users).where(eq(users.id, ana!.id)))[0]?.pagesPerWeek, 200);

      const status = async (slug: string) => {
        const [w] = await tx.select().from(works).where(eq(works.slug, slug));
        const [e] = await tx.select().from(readingEntries).where(and(eq(readingEntries.userId, ana!.id), eq(readingEntries.workId, w!.id)));
        return e?.status;
      };
      assert.equal(await status("licoes-de-estoicismo"), "read");
      assert.equal(await status("meditacoes"), "reading"); // seed: Ana está lendo; não vira "lido"
      assert.equal((await tx.select().from(userTracks).where(and(eq(userTracks.userId, ana!.id), eq(userTracks.trackId, t!.id)))).length, 1);

      // refazer o questionário atualiza, não duplica
      await saveOnboarding(tx as unknown as DB, ana!.id, { ...answers, interests: ["artes"] }, t!.id);
      assert.deepEqual((await tx.select().from(userPreferences).where(eq(userPreferences.userId, ana!.id)))[0]?.interests, ["artes"]);
    }));
});
