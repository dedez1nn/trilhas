/**
 * Normalização e busca externa sobre respostas reais salvas em tests/fixtures
 * (Google Books e Open Library, novembro de 2026). Não acessa a rede.
 */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { sql } from "drizzle-orm";
import { cleanAuthorName, cleanTitle, dedupeAuthors, parseYear } from "../src/lib/server/external/clean.ts";
import { normalizeGoogleVolume, type GoogleVolume } from "../src/lib/server/external/google-books.ts";
import { normalizeOpenLibraryDoc } from "../src/lib/server/external/open-library.ts";
import { baseTitleKey, groupEditions, searchExternal } from "../src/lib/server/external/search.ts";
import { fixAllCaps, guessLang, isbn10to13, pickIsbn13, relevance, stripHtml } from "../src/lib/server/external/text.ts";
import { fakeFetch } from "./fixtures/fake-fetch.ts";
import { client, inRollback } from "./helpers.ts";

after(() => client.end());

const vol = (id: string, info: GoogleVolume["volumeInfo"]): GoogleVolume => ({ id, volumeInfo: info });
const isbns = (...ids: string[]) =>
  ids.map((identifier) => ({ type: identifier.length === 13 ? "ISBN_13" : "ISBN_10", identifier }));

describe("texto", () => {
  test("ISBN-10 vira ISBN-13 (pares reais do Google Books)", () => {
    assert.equal(isbn10to13("1619651882"), "9781619651883");
    assert.equal(isbn10to13("658781767X"), "9786587817675");
    assert.equal(isbn10to13("1619651883"), null); // dígito verificador errado
  });

  test("pickIsbn13 prefere ISBN-13 válido e converte ISBN-10 se for o único", () => {
    assert.equal(pickIsbn13(["6587885330", "9786587885339"]), "9786587885339");
    assert.equal(pickIsbn13(["6587885330"]), "9786587885339");
    assert.equal(pickIsbn13(["9786587885330", "lixo"]), null);
  });

  test("idioma pelo texto", () => {
    assert.equal(guessLang("O Manual de Epicteto - Versão Bilingue"), "pt");
    assert.equal(guessLang("Meditaciones: cómo tener una actitud estoica ante los problemas de la vida"), "es");
    assert.equal(guessLang("This is the stoic legacy that the emperor left us, with notes"), "en");
    assert.equal(guessLang("Epicteto"), null);
  });

  test("caixa alta só é corrigida quando o título é quase todo maiúsculo", () => {
    assert.equal(fixAllCaps("MEDITAÇÕES DE MARCO AURÉLIO"), "Meditações de Marco Aurélio");
    assert.equal(fixAllCaps("Meditações de Marco Aurélio"), "Meditações de Marco Aurélio");
  });

  test("relevância separa resultado de ruído", () => {
    assert.ok(relevance("epiteto manual", "Manual de Epicteto") >= 0.5);
    assert.ok(relevance("epicteto manual", "Diccionario general de bibliografía española") < 0.5);
    assert.ok(relevance("estoic", "Lições de Estoicismo") === 1);
  });

  test("stripHtml", () => {
    assert.equal(stripHtml("<p><b>Clássico</b> do estoicismo &amp; mais</p>"), "Clássico do estoicismo & mais");
  });

  test("ano", () => {
    assert.equal(parseYear("2020-10-07"), 2020);
    assert.equal(parseYear("2012-04"), 2012);
    assert.equal(parseYear(undefined), null);
  });
});

describe("limpeza de título", () => {
  test("tira autor colado com separador", () => {
    assert.equal(cleanTitle("Sobre a Brevidade da Vida - Sêneca", ["Sêneca"]).title, "Sobre a Brevidade da Vida");
    assert.equal(cleanTitle("MEDITAÇÕES - Marco Aurélio", ["Marco Aurelio"]).title, "Meditações");
    assert.equal(
      cleanTitle("Séneca - Sobre a Brevidade Da Vida", ["James Harris", "Lucius Seneca"]).title,
      "Sobre a Brevidade Da Vida",
    );
  });

  test("não tira nome que não é do autor da edição", () => {
    const t = "Marco Aurélio - Cartas, discursos e editos célebres";
    assert.equal(cleanTitle(t, ["Aldo Dinucci"]).title, t);
  });

  test("mantém 'de <autor>' sem separador, que pode ser o título real", () => {
    assert.equal(cleanTitle("Meditações de Marco Aurélio", ["Marco Aurélio"]).title, "Meditações de Marco Aurélio");
  });

  test("separa nota de edição", () => {
    assert.deepEqual(cleanTitle("Meditações - Ed. Bolso", []), { title: "Meditações", editionNote: "Ed. Bolso" });
    assert.deepEqual(cleanTitle("Sobre a brevidade da vida – Edição Bilíngue", []), {
      title: "Sobre a brevidade da vida",
      editionNote: "Edição Bilíngue",
    });
    assert.deepEqual(cleanTitle("Meditaciones (Spanish Edition)", []), {
      title: "Meditaciones",
      editionNote: "Spanish Edition",
    });
  });

  test("autores repetidos ou em caixa alta", () => {
    assert.deepEqual(dedupeAuthors(["Marco Aurélio", "MARCO AURELIO", " Daniel  Paz "]), ["Marco Aurélio", "Daniel Paz"]);
  });

  test("datas de vida saem do nome do autor (formato de catálogo, visto ao vivo)", () => {
    assert.equal(cleanAuthorName("4 A.C.-65 D.C. Seneca"), "Seneca");
    assert.equal(cleanAuthorName("Hadot, Pierre, 1922-2010"), "Hadot, Pierre");
    assert.equal(cleanAuthorName("Marco Aurélio"), "Marco Aurélio");
    assert.equal(cleanAuthorName("Robert 2nd"), "Robert 2nd");
  });

  test("título-base para agrupar", () => {
    const authors = ["Marco Aurélio", "Epicteto"];
    assert.equal(baseTitleKey("Meditações de Marco Aurélio", authors), "meditacoes");
    assert.equal(baseTitleKey("O Manual de Epicteto", authors), "manual");
    assert.equal(baseTitleKey("Manual de Epicteto: A arte de viver melhor", authors), "manual");
    assert.equal(baseTitleKey("Epicteto", authors), "epicteto"); // não fica vazio
  });
});

describe("Google Books", () => {
  test("corrige idioma, título, páginas zeradas e capa", () => {
    const e = normalizeGoogleVolume(
      vol("ZXfrEAAAQBAJ", {
        title: "MEDITAÇÕES - Marco Aurélio",
        authors: ["Marco Aurelio"],
        publisher: "Lebooks Editora",
        publishedDate: "2023-12-28",
        description: "Marco Aurélio Antonino foi imperador e é lembrado como um dos maiores estoicos. Não há...",
        industryIdentifiers: isbns("9786558943754", "6558943751"),
        pageCount: 0,
        language: "es",
        imageLinks: { thumbnail: "http://books.google.com/books/content?id=x&zoom=1&edge=curl" },
      }),
    );
    assert.ok(e);
    assert.equal(e.title, "Meditações");
    assert.equal(e.rawTitle, "MEDITAÇÕES - Marco Aurélio");
    assert.equal(e.lang, "pt");
    assert.equal(e.langGuessed, true);
    assert.equal(e.pageCount, null);
    assert.equal(e.year, 2023);
    assert.equal(e.coverUrl, "https://books.google.com/books/content?id=x&zoom=1");
    assert.deepEqual(e.refs, { googleBooks: "ZXfrEAAAQBAJ" });
  });

  test("editora igual ao autor é descartada", () => {
    const e = normalizeGoogleVolume(
      vol("x", { title: "Introdução ao Manual de Epicteto", authors: ["Aldo Dinucci"], publisher: "ALDO DINUCCI", industryIdentifiers: isbns("9788587110923") }),
    );
    assert.equal(e?.publisher, null);
  });

  test("sem ISBN é descartado (digitalizações e autopublicados sem identificação)", () => {
    assert.equal(
      normalizeGoogleVolume(vol("x", { title: "Diccionario general de bibliografía española", industryIdentifiers: [{ type: "OTHER", identifier: "CORNELL:31924092895337" }] })),
      null,
    );
    assert.equal(normalizeGoogleVolume(vol("y", { title: "Marco Aurélio e Seus Ensinamentos" })), null);
  });
});

describe("Open Library", () => {
  test("usa a edição destacada e só confia em páginas/ano com edição única", () => {
    const e = normalizeOpenLibraryDoc({
      key: "/works/OL28769117W",
      title: "Meditações",
      author_name: ["Marco Aurélio"],
      first_publish_year: 2021,
      edition_count: 1,
      number_of_pages_median: 210,
      cover_i: 13264786,
      editions: { docs: [{ key: "/books/OL39484555M", title: "Meditações", language: ["por"], isbn: ["9786587885339", "6587885330"] }] },
    });
    assert.ok(e);
    assert.equal(e.lang, "pt");
    assert.equal(e.pageCount, 210);
    assert.equal(e.year, 2021);
    assert.equal(e.coverUrl, "https://covers.openlibrary.org/b/id/13264786-M.jpg");
    assert.deepEqual(e.refs, { openLibraryWork: "OL28769117W", openLibraryEdition: "OL39484555M" });

    const canonical = normalizeOpenLibraryDoc({
      key: "/works/OL1W", title: "Meditations", first_publish_year: 180, edition_count: 900,
      number_of_pages_median: 254, isbn: ["9780140449334"],
    });
    assert.equal(canonical?.year, null);
    assert.equal(canonical?.pageCount, null);
  });
});

describe("searchExternal (amostras reais)", () => {
  test("agrupa as edições de Meditações em português num grupo só", async () => {
    const { groups, warnings } = await searchExternal("meditacoes marco aurelio", { fetch: fakeFetch(), googleApiKey: "k" });
    assert.deepEqual(warnings, []);
    const [top] = groups;
    assert.equal(top?.title, "Meditações");
    assert.deepEqual(top?.authors, ["Marco Aurélio"]);
    assert.ok(top!.editions.length >= 10);
    assert.ok(top!.editions.every((e) => e.lang === "pt"));
    // espanhol fica em grupo próprio
    assert.ok(groups.some((g) => g.key === "meditaciones" && g.editions.every((e) => e.lang === "es")));
  });

  test("mescla a mesma edição vinda das duas fontes pelo ISBN", async () => {
    const { groups } = await searchExternal("meditacoes marco aurelio", { fetch: fakeFetch(), googleApiKey: "k" });
    const e = groups.flatMap((g) => g.editions).find((x) => x.isbn13 === "9781097969579");
    assert.ok(e?.refs.googleBooks && e.refs.openLibraryWork && e.refs.openLibraryEdition);
  });

  test("descarta ruído", async () => {
    const all = async (q: string) =>
      (await searchExternal(q, { fetch: fakeFetch(), googleApiKey: "k", limit: 100 })).groups.flatMap((g) => g.editions.map((e) => e.title));
    const titles = [...(await all("epicteto manual")), ...(await all("sobre a brevidade da vida seneca"))];
    for (const noise of ["Diccionario", "Carapuceiro", "Maçonaria", "Cristão Mudo", "Grande diccionario"])
      assert.ok(!titles.some((t) => t.includes(noise)), `ruído presente: ${noise}`);
  });

  test("não junta 'Introdução ao Manual' (Dinucci) com o Manual de Epicteto", async () => {
    const { groups } = await searchExternal("epicteto manual", { fetch: fakeFetch(), googleApiKey: "k" });
    const manual = groups.find((g) => g.key === "manual");
    assert.ok(manual);
    assert.ok(!manual.editions.some((e) => e.title.startsWith("Introdução")));
  });

  test("resumos de terceiros ficam abaixo do livro (visto ao vivo)", () => {
    const base = normalizeGoogleVolume(vol("a", { title: "O obstáculo é o caminho", authors: ["Ryan Holiday"], industryIdentifiers: isbns("9788547001353") }))!;
    const summary = normalizeGoogleVolume(
      vol("b", {
        title: "Resumo & Guia De Estudo - O Obstaculo E O Caminho (The Obstacle Is The Way) - Baseado No Livro De Ryan Holiday",
        authors: ["Sapiens Livros Rapidos"],
        industryIdentifiers: isbns("9786500737264"),
      }),
    )!;
    const groups = groupEditions([{ e: summary, r: 1 }, { e: base, r: 1 }], "pt").sort((a, b) => b.score - a.score);
    assert.equal(groups[0]?.title, "O obstáculo é o caminho");
    assert.equal(groups[1]?.derivative, true);
  });

  test("uma fonte fora do ar não derruba a busca", async () => {
    const { groups, warnings } = await searchExternal("meditacoes marco aurelio", {
      fetch: fakeFetch({ google: 429 }),
      googleApiKey: "k",
    });
    assert.match(warnings[0] ?? "", /HTTP 429.*cota/);
    assert.ok(groups.length > 0);
    assert.ok(groups.flatMap((g) => g.editions).every((e) => !e.refs.googleBooks));
  });

  test("sem chave, avisa e usa só o Open Library", async () => {
    const f = fakeFetch();
    const { warnings } = await searchExternal("meditacoes marco aurelio", { fetch: f, googleApiKey: null });
    assert.match(warnings[0] ?? "", /GOOGLE_BOOKS_API_KEY/);
    assert.ok(f.calls.every((u) => !u.includes("googleapis")));
  });

  test("Open Library recebe User-Agent e nenhuma URL leva a chave para fora do Google", async () => {
    const seen: { url: string; ua?: string }[] = [];
    const base = fakeFetch();
    const spy = (async (url: string, init?: { headers?: Record<string, string> }) => {
      seen.push({ url, ua: init?.headers?.["User-Agent"] });
      return base(url, init);
    }) as typeof base;
    await searchExternal("meditacoes", { fetch: spy, googleApiKey: "SEGREDO" });
    const ol = seen.find((s) => s.url.includes("openlibrary.org"));
    assert.ok(ol?.ua?.startsWith("trilhas/"));
    assert.ok(!ol?.url.includes("SEGREDO"));
  });

  test("cache: segunda busca igual não chama a rede", () =>
    inRollback(async (tx) => {
      await tx.execute(sql`DELETE FROM external_cache`); // desfeito no fim, junto com o resto
      const f = fakeFetch();
      await searchExternal("Meditações Marco Aurélio", { db: tx, fetch: f, googleApiKey: "SEGREDO" });
      assert.equal(f.calls.length, 2);
      // mesma consulta com outra grafia cai na mesma chave
      await searchExternal("meditacoes marco aurelio", { db: tx, fetch: f, googleApiKey: "SEGREDO" });
      assert.equal(f.calls.length, 2);

      const keys = await tx.execute<{ key: string }>(sql`SELECT key FROM external_cache ORDER BY key`);
      assert.deepEqual(keys.map((k) => k.key), [
        "google_books:pt:meditacoes marco aurelio",
        "open_library:pt:meditacoes marco aurelio",
      ]);
      const leaked = await tx.execute(sql`SELECT 1 FROM external_cache WHERE payload::text LIKE '%SEGREDO%'`);
      assert.equal(leaked.length, 0);
    }));

  test("cache: resposta com erro não é gravada", () =>
    inRollback(async (tx) => {
      await tx.execute(sql`DELETE FROM external_cache`);
      await searchExternal("meditacoes", { db: tx, fetch: fakeFetch({ google: 500 }), googleApiKey: "k" });
      const rows = await tx.execute<{ key: string }>(sql`SELECT key FROM external_cache`);
      assert.deepEqual(rows.map((r) => r.key), ["open_library:pt:meditacoes"]);
    }));
});

