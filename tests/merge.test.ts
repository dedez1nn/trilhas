/** Junção de obras e fila de revisão. Requer o seed. Tudo em transação desfeita. */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { and, eq, or, sql } from "drizzle-orm";
import { importGroup } from "../src/lib/server/catalog/import.ts";
import {
  confirmDuplicate,
  dismissDuplicate,
  listDuplicateQueue,
  MergeCycleError,
  MergeError,
  mergeWorks,
  resolveWorkSlug,
} from "../src/lib/server/catalog/merge.ts";
import {
  authors,
  editions,
  readingEntries,
  trackItems,
  tracks,
  users,
  workAuthors,
  workDuplicateCandidates,
  workEdges,
  workMerges,
  works,
} from "../src/lib/server/db/schema.ts";
import { searchExternal } from "../src/lib/server/external/search.ts";
import { searchWorks } from "../src/lib/server/queries/search.ts";
import { fakeFetch } from "./fixtures/fake-fetch.ts";
import { client, inRollback, type Tx } from "./helpers.ts";

after(() => client.end());

async function idOf(tx: Tx, slug: string) {
  const [w] = await tx.select().from(works).where(eq(works.slug, slug));
  assert.ok(w, `obra ${slug} não existe`);
  return w.id;
}
async function userId(tx: Tx, username: string) {
  const [u] = await tx.select().from(users).where(eq(users.username, username));
  return u!.id;
}

/** Importa "Meditaciones" das amostras: obra nova com `meditacoes` como candidata. */
async function importMeditaciones(tx: Tx) {
  const { groups } = await searchExternal("meditacoes marco aurelio", { fetch: fakeFetch(), googleApiKey: "k" });
  const r = await importGroup(tx, groups.find((g) => g.key === "meditaciones")!);
  assert.equal(r.created, true);
  return r.workId;
}

describe("fila de revisão", () => {
  test("lista a candidata com estatísticas e sugere manter a obra curada", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const queue = await listDuplicateQueue(tx);
      assert.equal(queue.length, 1);
      const [item] = queue;
      assert.equal(item!.work.id, es);
      assert.equal(item!.work.editions, 4);
      assert.equal(item!.work.curated, false);
      assert.equal(item!.candidate.slug, "meditacoes");
      assert.equal(item!.candidate.curated, true); // está no trilho e tem arestas
      assert.equal(item!.suggestedKeepId, item!.candidate.id);
    }));

  test("descartar tira da fila e não pode ser repetido", () =>
    inRollback(async (tx) => {
      await importMeditaciones(tx);
      const [item] = await listDuplicateQueue(tx);
      await dismissDuplicate(tx, item!.id, await userId(tx, "curadoria"));
      assert.deepEqual(await listDuplicateQueue(tx), []);
      await assert.rejects(dismissDuplicate(tx, item!.id, null), MergeError);
    }));

  test("confirmar junta as duas na sugerida", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const [item] = await listDuplicateQueue(tx);
      const r = await confirmDuplicate(tx, item!.id, { reviewerId: await userId(tx, "curadoria") });

      assert.equal(r.keptWorkId, keep);
      assert.equal(r.removedSlug, "meditaciones");
      assert.equal(r.summary.editionsMoved, 4);
      assert.equal((await tx.select().from(works).where(eq(works.id, es))).length, 0);
      assert.equal((await tx.select().from(editions).where(eq(editions.workId, keep))).length, 4);
      assert.deepEqual(await listDuplicateQueue(tx), []);

      const [log] = await tx.select().from(workMerges);
      assert.equal(log?.removedSlug, "meditaciones");
      assert.equal(log?.keptWorkId, keep);
    }));

  test("confirmar com obra de fora do par é recusado", () =>
    inRollback(async (tx) => {
      await importMeditaciones(tx);
      const [item] = await listDuplicateQueue(tx);
      await assert.rejects(confirmDuplicate(tx, item!.id, { keepId: await idOf(tx, "sobre-a-ira") }), MergeError);
    }));
});

describe("mergeWorks", () => {
  test("busca e links antigos levam à obra que ficou", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      assert.equal((await searchWorks(tx, "meditaciones"))[0]?.id, es);
      await mergeWorks(tx, keep, es);

      // search_text da obra que ficou ganhou os títulos das edições em espanhol
      const after = await searchWorks(tx, "meditaciones");
      assert.equal(after[0]?.id, keep);
      assert.ok(!after.some((w) => w.id === es));
      assert.deepEqual(await resolveWorkSlug(tx, "meditaciones"), { id: keep, slug: "meditacoes", redirected: true });
      assert.deepEqual(await resolveWorkSlug(tx, "meditacoes"), { id: keep, slug: "meditacoes", redirected: false });
      assert.equal(await resolveWorkSlug(tx, "nao-existe"), null);
    }));

  test("leituras nas duas obras: fica o status mais avançado, completando nota", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const [ana, bruno] = [await userId(tx, "ana"), await userId(tx, "bruno")];
      // seed: Ana está lendo Meditações (sem nota). Aqui ela também marcou a edição espanhola como lida.
      await tx.insert(readingEntries).values([
        { userId: ana, workId: es, status: "read", rating: 8, finishedAt: "2026-11-01" },
        { userId: bruno, workId: es, status: "want" },
      ]);

      const r = await mergeWorks(tx, keep, es);
      assert.equal(r.summary.readingConflictsResolved, 1);
      assert.equal(r.summary.readingEntriesMoved, 1);

      const [anaEntry, ...rest] = await tx.select().from(readingEntries)
        .where(and(eq(readingEntries.userId, ana), eq(readingEntries.workId, keep)));
      assert.equal(rest.length, 0);
      assert.equal(anaEntry?.status, "read");
      assert.equal(anaEntry?.rating, 8);
      assert.equal(anaEntry?.startedAt, "2026-10-20"); // veio da leitura que perdeu
      const [brunoEntry] = await tx.select().from(readingEntries)
        .where(and(eq(readingEntries.userId, bruno), eq(readingEntries.workId, keep)));
      assert.equal(brunoEntry?.status, "want");
    }));

  test("arestas: laço removido, duplicata colapsada (fica a aprovada), resto movido", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const [manual, robertson, ira] = [
        await idOf(tx, "manual-de-epicteto"),
        await idOf(tx, "como-pensar-como-um-imperador-romano"),
        await idOf(tx, "sobre-a-ira"),
      ];
      const [estoicismo] = await tx.execute<{ id: number }>(sql`SELECT id::int FROM themes WHERE slug = 'estoicismo'`);
      const curadoria = await userId(tx, "curadoria");
      const base = { source: "community" as const, proposedBy: curadoria };
      await tx.insert(workEdges).values([
        { ...base, fromWorkId: es, toWorkId: keep, type: "deepens", status: "approved" }, // vira laço
        // iguais a arestas do seed depois da troca:
        { ...base, fromWorkId: manual, toWorkId: es, type: "prerequisite", themeId: estoicismo!.id, status: "proposed" },
        { ...base, fromWorkId: es, toWorkId: robertson, type: "deepens", status: "proposed" },
        { ...base, fromWorkId: es, toWorkId: ira, type: "counterpoint", status: "proposed" }, // só move
      ]);
      const edgesBefore = (await tx.select().from(workEdges)).length;

      const r = await mergeWorks(tx, keep, es);
      assert.equal(r.summary.edgesSelfLoopsRemoved, 1);
      assert.equal(r.summary.edgesDuplicatesRemoved, 2);
      assert.equal(r.summary.edgesMoved, 1);
      assert.equal((await tx.select().from(workEdges)).length, edgesBefore - 3);

      // as do seed continuam aprovadas, e nada aponta para a obra removida
      const prereq = await tx.select().from(workEdges)
        .where(and(eq(workEdges.fromWorkId, manual), eq(workEdges.toWorkId, keep), eq(workEdges.type, "prerequisite")));
      assert.deepEqual(prereq.map((e) => e.status), ["approved"]);
      assert.equal((await tx.select().from(workEdges).where(or(eq(workEdges.fromWorkId, es), eq(workEdges.toWorkId, es)))).length, 0);
      const [counter] = await tx.select().from(workEdges).where(and(eq(workEdges.toWorkId, ira), eq(workEdges.type, "counterpoint")));
      assert.equal(counter?.fromWorkId, keep);
    }));

  test("junção que criaria ciclo de prerrequisitos é cancelada por inteiro", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const cidadela = await idOf(tx, "a-cidadela-interior");
      // seed: Meditações → Cidadela. Com Cidadela → Meditaciones, juntar fecha o ciclo.
      await tx.insert(workEdges).values({
        fromWorkId: cidadela, toWorkId: es, type: "prerequisite", status: "approved", source: "curator",
      });

      await assert.rejects(mergeWorks(tx, keep, es), (err: unknown) => {
        assert.ok(err instanceof MergeCycleError);
        assert.match(err.message, /meditacoes → a-cidadela-interior → meditacoes/);
        return true;
      });
      // nada mudou
      assert.equal((await tx.select().from(works).where(eq(works.id, es))).length, 1);
      assert.equal((await tx.select().from(editions).where(eq(editions.workId, es))).length, 4);
      assert.equal((await tx.select().from(workMerges)).length, 0);
    }));

  test("mesmo trilho com as duas obras: fica o estágio mais cedo e a violação é reportada", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const [track] = await tx.select().from(tracks).where(eq(tracks.slug, "estoicismo-do-zero"));
      // Meditações está no estágio 3; a duplicata entra no 2, junto com o Manual (prerrequisito)
      await tx.insert(trackItems).values({ trackId: track!.id, workId: es, stage: 2, isOptional: true, note: "versão em espanhol" });

      const r = await mergeWorks(tx, keep, es);
      assert.equal(r.summary.trackItemsCollapsed, 1);
      const [item] = await tx.select().from(trackItems).where(and(eq(trackItems.trackId, track!.id), eq(trackItems.workId, keep)));
      assert.equal(item?.stage, 2);
      assert.equal(item?.isOptional, false); // obrigatório em um dos dois: continua obrigatório
      assert.equal(item?.note, "versão em espanhol"); // a que fica não tinha nota: herda
      assert.deepEqual(r.trackViolations[0]?.violations.map((v) => [v.before, v.after]), [["Manual (Encheirídion)", "Meditações"]]);
    }));

  test("campos vazios são completados; obra curada mantém autores; sem autores, herda", () =>
    inRollback(async (tx) => {
      const [a] = await tx.insert(works).values({ slug: "a", title: "A" }).returning();
      const [b] = await tx.insert(works).values({ slug: "b", title: "B", description: "desc", pageCount: 99, openlibraryId: "OL1W" }).returning();
      const [author] = await tx.insert(authors).values({ name: "Fulano" }).returning();
      await tx.insert(workAuthors).values({ workId: b!.id, authorId: author!.id });

      const r = await mergeWorks(tx, a!.id, b!.id);
      assert.deepEqual(r.summary.fieldsFilled.sort(), ["description", "openlibraryId", "pageCount"]);
      assert.equal(r.summary.authorsCopied, 1);
      const [after] = await tx.select().from(works).where(eq(works.id, a!.id));
      assert.equal(after?.openlibraryId, "OL1W");
      assert.equal(after?.description, "desc");
    }));

  test("redirecionamentos em cadeia: A → B → C leva o slug de A a C", () =>
    inRollback(async (tx) => {
      const [a, b, c] = await tx.insert(works).values([
        { slug: "x-a", title: "A" }, { slug: "x-b", title: "B" }, { slug: "x-c", title: "C" },
      ]).returning();
      await mergeWorks(tx, b!.id, a!.id);
      await mergeWorks(tx, c!.id, b!.id);
      assert.equal((await resolveWorkSlug(tx, "x-a"))?.slug, "x-c");
      assert.equal((await resolveWorkSlug(tx, "x-b"))?.slug, "x-c");
    }));

  test("outras candidatas da obra removida passam para a que fica", () =>
    inRollback(async (tx) => {
      const es = await importMeditaciones(tx);
      const keep = await idOf(tx, "meditacoes");
      const [other] = await tx.insert(works).values({ slug: "meditaciones-ilustrada", title: "Meditaciones ilustrada" }).returning();
      await tx.insert(workDuplicateCandidates).values({ workId: other!.id, candidateWorkId: es, score: 0.9, reason: "teste" });

      await mergeWorks(tx, keep, es);
      const queue = await listDuplicateQueue(tx);
      assert.deepEqual(queue.map((q) => [q.work.slug, q.candidate.slug]), [["meditaciones-ilustrada", "meditacoes"]]);
    }));

  test("não junta obra com ela mesma nem obra inexistente", () =>
    inRollback(async (tx) => {
      const keep = await idOf(tx, "meditacoes");
      await assert.rejects(mergeWorks(tx, keep, keep), MergeError);
      await assert.rejects(mergeWorks(tx, keep, 999_999), MergeError);
    }));
});
