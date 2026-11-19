/** Importação e busca do catálogo. Requer o seed. Usa as amostras reais, sem rede. */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { eq, like, sql } from "drizzle-orm";
import { importGroup, slugify } from "../src/lib/server/catalog/import.ts";
import { searchCatalog } from "../src/lib/server/catalog/search.ts";
import { authors, editions, workDuplicateCandidates, works } from "../src/lib/server/db/schema.ts";
import { searchExternal } from "../src/lib/server/external/search.ts";
import type { ExternalWorkGroup } from "../src/lib/server/external/types.ts";
import { searchWorks } from "../src/lib/server/queries/search.ts";
import { fakeFetch } from "./fixtures/fake-fetch.ts";
import { client, db, inRollback, type Tx } from "./helpers.ts";

after(() => client.end());

async function group(query: string, key: string): Promise<ExternalWorkGroup> {
  const { groups } = await searchExternal(query, { fetch: fakeFetch(), googleApiKey: "k" });
  const g = groups.find((x) => x.key === key);
  assert.ok(g, `grupo "${key}" não encontrado em "${query}": ${groups.map((x) => x.key).join(", ")}`);
  return g;
}

const countAuthors = async (tx: Tx) => (await tx.select().from(authors)).length;

describe("importGroup", () => {
  test("edições de uma obra existente entram nela (título-base e autor)", () =>
    inRollback(async (tx) => {
      const authorsBefore = await countAuthors(tx);
      const r = await importGroup(tx, await group("meditacoes marco aurelio", "meditacoes"));
      assert.equal(r.created, false);
      assert.equal(r.slug, "meditacoes");
      assert.equal(r.match.kind, "title_author");
      assert.ok(r.editionsAdded.length >= 10);
      assert.deepEqual(r.conflicts, []);
      // obra existente: autores não mudam ("Marco Aurelio" não vira autor novo)
      assert.equal(await countAuthors(tx), authorsBefore);

      const [ed] = await tx.select().from(editions).where(eq(editions.isbn13, "9786555190694"));
      assert.equal(ed?.source, "google_books");
      assert.equal(ed?.lang, "pt");
      assert.equal(ed?.publisher, "Iluminuras");
    }));

  test("reimportar é idempotente e casa pelo ISBN", () =>
    inRollback(async (tx) => {
      const g = await group("meditacoes marco aurelio", "meditacoes");
      const first = await importGroup(tx, g);
      const second = await importGroup(tx, g);
      assert.equal(second.match.kind, "isbn");
      assert.equal(second.workId, first.workId);
      assert.deepEqual(second.editionsAdded, []);
      assert.equal(second.editionsSkipped.length, first.editionsAdded.length);
    }));

  test("tradução com título diferente vira obra nova com candidata a duplicata", () =>
    inRollback(async (tx) => {
      const r = await importGroup(tx, await group("meditacoes marco aurelio", "meditaciones"));
      assert.equal(r.created, true);
      assert.equal(r.slug, "meditaciones");
      assert.deepEqual(r.duplicateCandidates.map((c) => c.slug), ["meditacoes"]);

      const [cand] = await tx.select().from(workDuplicateCandidates).where(eq(workDuplicateCandidates.workId, r.workId));
      assert.equal(cand?.status, "pending");
      // autor reaproveitado pela grafia sem acento
      const linked = await tx.execute<{ name: string }>(sql`
        SELECT a.name FROM work_authors wa JOIN authors a ON a.id = wa.author_id WHERE wa.work_id = ${r.workId}`);
      assert.deepEqual(linked.map((l) => l.name), ["Marco Aurélio"]);
    }));

  test("título parecido de outro autor não é candidata", () =>
    inRollback(async (tx) => {
      const r = await importGroup(tx, await group("epicteto manual", "introducao ao manual"));
      assert.equal(r.created, true);
      assert.deepEqual(r.duplicateCandidates, []);
    }));

  test("título parecido do mesmo autor, mas outro assunto, não é candidata", () =>
    inRollback(async (tx) => {
      // "Sobre a Ira" e "Sobre a Brevidade da Vida" (ambos de Sêneca, no seed)
      const g = await group("sobre a brevidade da vida seneca", "sobre a brevidade da vida");
      const fake: ExternalWorkGroup = {
        ...g,
        key: "sobre ira",
        title: "Sobre a Ira",
        editions: [{ ...g.primary, title: "Sobre a Ira", rawTitle: "Sobre a Ira", isbn13: "9786500737264", refs: {} }],
      };
      const r = await importGroup(tx, fake);
      assert.equal(r.slug, "sobre-a-ira");
      assert.equal(r.match.kind, "title_author");
    }));

  test("ISBN que já pertence a outra obra não é movido", () =>
    inRollback(async (tx) => {
      const g = await group("meditacoes marco aurelio", "meditacoes");
      const [ira] = await tx.select().from(works).where(eq(works.slug, "sobre-a-ira"));
      const stolen = g.editions[0]!.isbn13;
      await tx.insert(editions).values({ workId: ira!.id, isbn13: stolen, lang: "pt", title: "cadastro errado" });

      const r = await importGroup(tx, g);
      assert.equal(r.slug, "meditacoes"); // a maioria dos ISBNs não estava em lugar nenhum
      assert.deepEqual(r.conflicts, [{ isbn13: stolen, workId: ira!.id, slug: "sobre-a-ira" }]);
      const [still] = await tx.select().from(editions).where(eq(editions.isbn13, stolen));
      assert.equal(still?.workId, ira!.id);
    }));

  test("resumo agrupado com edições reais não vira edição da obra", () =>
    inRollback(async (tx) => {
      const g = await group("meditacoes marco aurelio", "meditacoes");
      const summary = { ...g.editions[0]!, isbn13: "9782390801061", title: "Meditações (análise de livro)", rawTitle: "Meditações (análise de livro)", refs: {} };
      const r = await importGroup(tx, { ...g, editions: [...g.editions, summary] });
      assert.ok(r.editionsSkipped.includes("9782390801061"));
      assert.equal((await tx.select().from(editions).where(eq(editions.isbn13, "9782390801061"))).length, 0);
    }));

  test("slug único", () =>
    inRollback(async (tx) => {
      await tx.insert(works).values({ slug: "meditaciones", title: "Outra" });
      const r = await importGroup(tx, await group("meditacoes marco aurelio", "meditaciones"));
      assert.equal(r.slug, "meditaciones-2");
      assert.equal(slugify("Sobre a brevidade da vida & sobre o ócio"), "sobre-a-brevidade-da-vida-sobre-o-ocio");
      assert.equal(slugify("«»"), "obra");
    }));

  test("importações simultâneas do mesmo livro criam uma obra só", async () => {
    // Precisa de transações reais e concorrentes: grava de verdade e limpa no fim.
    const g = await group("meditacoes marco aurelio", "meditaciones");
    try {
      const results = await Promise.all([importGroup(db, g), importGroup(db, g), importGroup(db, g)]);
      assert.equal(new Set(results.map((r) => r.workId)).size, 1);
      assert.equal(results.filter((r) => r.created).length, 1);
      const rows = await db.select().from(works).where(like(works.slug, "meditaciones%"));
      assert.equal(rows.length, 1);
    } finally {
      await db.delete(works).where(like(works.slug, "meditaciones%"));
    }
  });
});

describe("searchCatalog", () => {
  test("resultado local bom não gasta chamada externa", async () => {
    const f = fakeFetch();
    const r = await searchCatalog(db, "meditacoes", { fetch: f, googleApiKey: "k" });
    assert.equal(r.usedExternal, false);
    assert.equal(r.local[0]?.slug, "meditacoes");
    assert.equal(f.calls.length, 0);
  });

  test("sem resultado local, consulta fora e esconde o que já está cadastrado", () =>
    inRollback(async (tx) => {
      const f = fakeFetch();
      const before = await searchCatalog(tx, "epicteto manual", { fetch: f, googleApiKey: "k", forceExternal: true });
      assert.equal(before.usedExternal, true);
      assert.ok(before.external.some((g) => g.key === "introducao ao manual"));

      await importGroup(tx, before.external.find((g) => g.key === "introducao ao manual")!);
      const afterImport = await searchCatalog(tx, "epicteto manual", { fetch: f, googleApiKey: "k", forceExternal: true });
      assert.ok(!afterImport.external.some((g) => g.key === "introducao ao manual"));
      // e agora aparece no banco
      assert.ok((await searchWorks(tx, "introducao ao manual")).some((w) => w.slug === "introducao-ao-manual-de-epicteto"));
    }));

  test("busca local acha a obra pelo título de uma edição importada", () =>
    inRollback(async (tx) => {
      assert.deepEqual((await searchWorks(tx, "mim mesmo")).map((w) => w.slug), []);
      await importGroup(tx, await group("meditacoes marco aurelio", "meditacoes"));
      // edição "Meditações de Marco Aurélio" e subtítulo não entram, mas o título da edição sim
      const [r] = await searchWorks(tx, "Meditações de Marco Aurélio");
      assert.equal(r?.slug, "meditacoes");
      assert.equal(r?.localTitle, "Meditações");
    }));
});
