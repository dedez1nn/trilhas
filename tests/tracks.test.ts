/** Validação, carga e publicação de trilhas curadas. Usa as amostras reais, sem rede. */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { TRACKS } from "../content/trilhas/index.ts";
import { validateTrack, type TrackDef } from "../content/types.ts";
import { loadTrack, pickGroup, publishTrack, PublishError } from "../src/lib/server/catalog/tracks.ts";
import type { DB } from "../src/lib/server/db/client.ts";
import { editions, trackItems, tracks, users, workEdges, works } from "../src/lib/server/db/schema.ts";
import { searchExternal } from "../src/lib/server/external/search.ts";
import { fakeFetch } from "./fixtures/fake-fetch.ts";
import { client, inRollback, type Tx } from "./helpers.ts";

after(() => client.end());

const base: TrackDef = {
  slug: "teste-trilha",
  title: "Trilha de teste",
  description: "",
  theme: { slug: "tema-teste", name: "Tema de teste", parent: { slug: "filosofia", name: "Filosofia" } },
  works: [
    { slug: "manual-de-epicteto", title: "Manual de Epicteto", authors: ["Epicteto"], year: 125, lang: "grc", difficulty: 1, isFiction: false, description: "d", query: "epicteto manual" },
    { slug: "meditacoes", title: "Meditações", authors: ["Marco Aurélio"], year: 180, lang: "grc", difficulty: 2, isFiction: false, description: "d", query: "meditacoes marco aurelio" },
    { slug: "livro-inexistente", title: "Livro Inexistente", authors: ["Fulano de Tal"], year: 2000, lang: "pt", difficulty: 3, isFiction: true, description: "d", query: "xyz" },
  ],
  edges: [{ from: "meditacoes", to: "livro-inexistente", type: "prerequisite", rationale: "porque sim" }],
  stages: [[{ work: "manual-de-epicteto" }], [{ work: "meditacoes" }], [{ work: "livro-inexistente" }]],
};

const opts = { fetch: fakeFetch(), googleApiKey: "k" };
const curadoria = async (tx: Tx) => (await tx.select().from(users).where(eq(users.username, "curadoria")))[0]!.id;

describe("validateTrack", () => {
  test("as trilhas de content/ são consistentes", () => {
    for (const t of TRACKS) assert.deepEqual(validateTrack(t), [], t.slug);
  });

  test("pega prerrequisito fora de ordem, obra desconhecida e ciclo", () => {
    const bad: TrackDef = {
      ...base,
      edges: [
        { from: "livro-inexistente", to: "meditacoes", type: "prerequisite", rationale: "" },
        { from: "meditacoes", to: "livro-inexistente", type: "prerequisite", rationale: "" },
        { from: "meditacoes", to: "fantasma", type: "deepens", rationale: "" },
      ],
    };
    const errors = validateTrack(bad).join("\n");
    assert.match(errors, /"livro-inexistente" \(etapa 3\) é prerrequisito de "meditacoes" \(etapa 2\)/);
    assert.match(errors, /obra desconhecida "fantasma"/);
    assert.match(errors, /ciclo de prerrequisitos/);
  });
});

describe("pickGroup", () => {
  test("escolhe o grupo certo e recusa autor diferente", async () => {
    const { groups } = await searchExternal("epicteto manual", opts);
    assert.equal(pickGroup(base.works[0]!, groups)?.group.key, "manual");
    // com o autor certo, "Introdução ao Manual" (Dinucci) acha o próprio grupo, não o Manual
    const intro = { ...base.works[0]!, title: "Introdução ao Manual de Epicteto", authors: ["Aldo Dinucci"] };
    assert.equal(pickGroup(intro, groups)?.group.key, "introducao ao manual");
    // título certo, autor sem relação: nada
    const wrongAuthor = { ...base.works[0]!, authors: ["Fulano de Tal"] };
    assert.equal(pickGroup(wrongAuthor, groups), null);
  });
});

describe("loadTrack e publishTrack", () => {
  test("carrega como rascunho, com relações propostas, e publica", () =>
    inRollback(async (tx) => {
      const report = await loadTrack(tx as unknown as DB, base, opts);
      const bySlug = Object.fromEntries(report.works.map((w) => [w.slug, w]));

      // seed já tinha "meditacoes": as edições entram na mesma obra
      assert.equal(bySlug["meditacoes"]?.outcome, "ja-existia");
      assert.ok(bySlug["meditacoes"]!.editions >= 10);
      assert.equal(bySlug["livro-inexistente"]?.outcome, "sem-edicoes");
      assert.equal(report.isPublic, false);

      const [track] = await tx.select().from(tracks).where(eq(tracks.slug, "teste-trilha"));
      assert.equal(track?.isPublic, false);
      assert.equal((await tx.select().from(trackItems).where(eq(trackItems.trackId, track!.id))).length, 3);

      // a curadoria manda no título
      const [w] = await tx.select().from(works).where(eq(works.slug, "livro-inexistente"));
      assert.equal(w?.title, "Livro Inexistente");
      const [edge] = await tx.select().from(workEdges).where(eq(workEdges.toWorkId, w!.id));
      assert.equal(edge?.status, "proposed");
      assert.equal(edge?.source, "llm");

      const r = await publishTrack(tx as unknown as DB, "teste-trilha", await curadoria(tx));
      assert.equal(r.approved, 1);
      assert.equal((await tx.select().from(tracks).where(eq(tracks.slug, "teste-trilha")))[0]?.isPublic, true);
      assert.equal((await tx.select().from(workEdges).where(eq(workEdges.id, edge!.id)))[0]?.status, "approved");
    }));

  test("recarregar é idempotente", () =>
    inRollback(async (tx) => {
      await loadTrack(tx as unknown as DB, base, opts);
      const count = async () => (await tx.select().from(editions)).length;
      const before = await count();
      const again = await loadTrack(tx as unknown as DB, base, opts);
      assert.equal(await count(), before);
      assert.equal(again.edgesProposed, 0);
    }));

  test("publicar recusa etapas que contradizem prerrequisitos já aprovados", () =>
    inRollback(async (tx) => {
      // seed: Manual → Meditações aprovado. Aqui Meditações vem antes.
      const reversed: TrackDef = { ...base, edges: [], stages: [[{ work: "meditacoes" }], [{ work: "manual-de-epicteto" }], [{ work: "livro-inexistente" }]] };
      await loadTrack(tx as unknown as DB, reversed, opts);
      await assert.rejects(publishTrack(tx as unknown as DB, "teste-trilha", await curadoria(tx)), PublishError);
    }));

  test("correção de edição pela curadoria", () =>
    inRollback(async (tx) => {
      const fixed: TrackDef = {
        ...base,
        works: base.works.map((w) => (w.slug === "meditacoes" ? { ...w, editionFixes: [{ isbn13: "9786555190694", title: "Meditações (corrigido)" }] } : w)),
      };
      await loadTrack(tx as unknown as DB, fixed, opts);
      const [ed] = await tx.select().from(editions).where(and(eq(editions.isbn13, "9786555190694")));
      assert.equal(ed?.title, "Meditações (corrigido)");
    }));
});
