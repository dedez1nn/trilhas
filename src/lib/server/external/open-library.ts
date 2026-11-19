/**
 * Cliente e normalização do Open Library.
 *
 * Papel secundário: em buscas em português, o Open Library devolve cada edição
 * brasileira como uma "obra" separada, sem ligação com a obra canônica, e lista
 * tradutores como autores. O valor dele aqui é completar edições que o Google
 * também achou (capa, páginas) e trazer o id do Open Library para a importação.
 */
import { cleanTitle, dedupeAuthors, parseYear } from "./clean.ts";
import { guessLang, normalizeLang, pickIsbn13 } from "./text.ts";
import type { ExternalEdition, FetchLike } from "./types.ts";

export type OpenLibraryDoc = {
  key: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  isbn?: string[];
  language?: string[];
  number_of_pages_median?: number;
  cover_i?: number;
  edition_count?: number;
  editions?: { docs?: { key: string; title?: string; language?: string[]; isbn?: string[] }[] };
};

export type OpenLibrarySearchResponse = { numFound?: number; docs?: OpenLibraryDoc[] };

/** O Open Library pede um User-Agent que identifique o app. Sem dados pessoais. */
export const OPEN_LIBRARY_USER_AGENT = "trilhas/0.1 (projeto pessoal em desenvolvimento)";

const OL_LANG: Record<string, string> = { pt: "por", es: "spa", en: "eng" };

const FIELDS = [
  "key", "title", "author_name", "first_publish_year", "isbn", "language",
  "number_of_pages_median", "cover_i", "edition_count",
  "editions", "editions.key", "editions.title", "editions.language", "editions.isbn",
].join(",");

export function openLibraryUrl(query: string, lang: string): string {
  const params = new URLSearchParams({ q: query, limit: "10", fields: FIELDS });
  const olLang = OL_LANG[lang];
  // `lang` faz o Open Library escolher, em editions.docs, a edição nesse idioma.
  if (olLang) params.set("lang", olLang);
  return `https://openlibrary.org/search.json?${params}`;
}

/** Usa a edição destacada (editions.docs[0]); sem ISBN válido, descarta. */
export function normalizeOpenLibraryDoc(doc: OpenLibraryDoc): ExternalEdition | null {
  const edition = doc.editions?.docs?.[0];
  const rawTitle = edition?.title ?? doc.title;
  if (!rawTitle) return null;

  const isbn13 = pickIsbn13(edition?.isbn ?? doc.isbn ?? []);
  if (!isbn13) return null;

  const authors = dedupeAuthors(doc.author_name ?? []);
  const { title, editionNote } = cleanTitle(rawTitle, authors);
  const reported = normalizeLang(edition?.language?.[0] ?? (doc.language?.length === 1 ? doc.language[0] : null));
  const guessed = guessLang(rawTitle);
  const lang = guessed ?? reported;

  return {
    title,
    rawTitle,
    subtitle: null,
    editionNote,
    authors,
    publisher: null,
    // first_publish_year é da obra; só descreve a edição quando há uma edição só.
    year: doc.edition_count === 1 ? parseYear(doc.first_publish_year) : null,
    lang,
    langGuessed: guessed !== null && guessed !== reported,
    isbn13,
    // A mediana só descreve esta edição quando a obra tem uma edição só.
    pageCount: doc.edition_count === 1 ? (doc.number_of_pages_median ?? null) : null,
    coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
    description: null,
    refs: {
      openLibraryWork: doc.key.replace("/works/", ""),
      ...(edition ? { openLibraryEdition: edition.key.replace("/books/", "") } : {}),
    },
  };
}

export async function fetchOpenLibrary(
  fetchFn: FetchLike,
  query: string,
  { lang, timeoutMs }: { lang: string; timeoutMs: number },
): Promise<OpenLibrarySearchResponse> {
  const res = await fetchFn(openLibraryUrl(query, lang), {
    headers: { "User-Agent": OPEN_LIBRARY_USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Open Library respondeu HTTP ${res.status}`);
  return (await res.json()) as OpenLibrarySearchResponse;
}
