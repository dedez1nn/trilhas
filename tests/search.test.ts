/** Requer o banco com o seed carregado (npm run db:seed). */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { authors, editions, works } from "../src/lib/server/db/schema.ts";
import { searchWorks } from "../src/lib/server/queries/search.ts";
import { client, db, inRollback } from "./helpers.ts";

after(() => client.end());

const slugs = async (q: string, exec: Parameters<typeof searchWorks>[0] = db) =>
  (await searchWorks(exec, q)).map((r) => r.slug);

async function workId(slug: string) {
  const [w] = await db.select().from(works).where(eq(works.slug, slug));
  assert.ok(w, `seed sem a obra ${slug}`);
  return w.id;
}

describe("searchWorks", () => {
  test("ignora acentos e maiúsculas", async () => {
    assert.deepEqual(await slugs("MEDITACOES"), ["meditacoes"]);
    assert.deepEqual(await slugs("meditações"), ["meditacoes"]);
  });

  test("tolera erro de digitação", async () => {
    assert.deepEqual(await slugs("meditacos"), ["meditacoes"]);
    assert.deepEqual((await slugs("epiteto")).sort(), ["discursos-de-epicteto", "manual-de-epicteto"]);
  });

  test("busca por autor", async () => {
    assert.deepEqual(await slugs("marco aurelio"), ["meditacoes"]);
    assert.equal((await slugs("Sêneca")).length, 3);
  });

  test("várias palavras", async () => {
    assert.deepEqual(await slugs("brevidade vida"), ["sobre-a-brevidade-da-vida"]);
  });

  test("não traz resultado para termo sem relação", async () => {
    assert.deepEqual(await slugs("livro"), []);
    assert.deepEqual(await slugs("termodinâmica"), []);
  });

  test("consulta curta ou vazia devolve lista vazia", async () => {
    assert.deepEqual(await slugs(""), []);
    assert.deepEqual(await slugs("  a "), []);
  });

  test("% e _ não funcionam como curinga", async () => {
    assert.deepEqual(await slugs("%%"), []);
    assert.deepEqual(await slugs("__"), []);
  });

  test("devolve autores e ano", async () => {
    const [r] = await searchWorks(db, "diario estoico");
    assert.equal(r?.slug, "diario-estoico");
    assert.deepEqual(r?.authors, ["Ryan Holiday", "Stephen Hanselman"]);
    assert.equal(r?.firstPublished, 2016);
  });

  test("casar no título pesa mais que casar no autor", () =>
    inRollback(async (tx) => {
      await tx.insert(works).values({ slug: "epicteto-intro", title: "Epicteto: uma introdução" });
      const [first] = await searchWorks(tx, "epicteto");
      assert.equal(first?.slug, "epicteto-intro");
    }));

  test("limit", async () => {
    assert.equal((await searchWorks(db, "estoico", { limit: 1 })).length, 1);
  });
});

describe("triggers de search_text", () => {
  test("edição em outro idioma torna a obra encontrável pelo título traduzido", () =>
    inRollback(async (tx) => {
      // Título grego, sem semelhança com "Meditações" (já "meditations" casa por trigramas).
      assert.deepEqual(await slugs("heauton", tx), []);
      const id = await workId("meditacoes");
      const [ed] = await tx.insert(editions).values({ workId: id, lang: "grc", title: "Ta eis heauton" }).returning();
      assert.deepEqual(await slugs("heauton", tx), ["meditacoes"]);

      await tx.delete(editions).where(eq(editions.id, ed!.id));
      assert.deepEqual(await slugs("heauton", tx), []);
    }));

  test("edição no idioma preferido vira localTitle e dá bônus", () =>
    inRollback(async (tx) => {
      const id = await workId("discursos-de-epicteto");
      const [before] = (await searchWorks(tx, "discursos")).filter((r) => r.id === id);
      await tx.insert(editions).values({ workId: id, lang: "pt", title: "As Diatribes de Epicteto" });
      const [after] = (await searchWorks(tx, "discursos")).filter((r) => r.id === id);

      assert.equal(after?.localTitle, "As Diatribes de Epicteto");
      assert.ok(after!.score > before!.score);
      assert.deepEqual(await slugs("diatribes", tx), ["discursos-de-epicteto"]);
    }));

  test("renomear autor atualiza as obras dele", () =>
    inRollback(async (tx) => {
      await tx.update(authors).set({ name: "Lucius Annaeus Seneca" }).where(eq(authors.name, "Sêneca"));
      assert.equal((await slugs("annaeus", tx)).length, 3);
    }));

  test("mudar o título da obra atualiza a busca", () =>
    inRollback(async (tx) => {
      await tx.update(works).set({ title: "Pensamentos" }).where(eq(works.slug, "meditacoes"));
      assert.deepEqual(await slugs("pensamentos", tx), ["meditacoes"]);
      // continua achando pelo autor
      assert.deepEqual(await slugs("marco aurelio", tx), ["meditacoes"]);
    }));
});
