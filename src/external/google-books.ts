/** Cliente e normalização do Google Books (fonte principal para edições em português). */
import { cleanTitle, dedupeAuthors, parseYear } from "./clean.ts";
import { guessLang, normalizeLang, pickIsbn13, stripHtml } from "./text.ts";
import type { ExternalEdition, FetchLike } from "./types.ts";

export type GoogleVolume = {
  id: string;
  volumeInfo: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    publisher?: string;
    publishedDate?: string;
    description?: string;
    industryIdentifiers?: { type: string; identifier: string }[];
    pageCount?: number;
    language?: string;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
  };
};

export type GoogleSearchResponse = { totalItems?: number; items?: GoogleVolume[] };

export function googleBooksUrl(query: string, lang: string, apiKey: string | null): string {
  const params = new URLSearchParams({
    q: query,
    langRestrict: lang,
    maxResults: "20",
    printType: "books",
  });
  if (apiKey) params.set("key", apiKey);
  return `https://www.googleapis.com/books/v1/volumes?${params}`;
}

/**
 * Converte um volume em edição normalizada. Devolve null para volumes sem ISBN:
 * na amostra, eram digitalizações de biblioteca (dicionários do século XIX) ou
 * e-books autopublicados sem identificação, quase sempre ruído.
 */
export function normalizeGoogleVolume(volume: GoogleVolume): ExternalEdition | null {
  const v = volume.volumeInfo;
  if (!v.title) return null;

  const isbn13 = pickIsbn13(
    (v.industryIdentifiers ?? [])
      .filter((i) => i.type === "ISBN_13" || i.type === "ISBN_10")
      .map((i) => i.identifier),
  );
  if (!isbn13) return null;

  const authors = dedupeAuthors(v.authors ?? []);
  const { title, editionNote } = cleanTitle(v.title, authors);
  const subtitle = v.subtitle ? stripHtml(v.subtitle) : null;
  const description = v.description ? stripHtml(v.description) : null;

  // O campo language erra muito (edições brasileiras como "en" e "es"),
  // então o texto tem prioridade quando dá sinal claro.
  const reported = normalizeLang(v.language);
  const guessed = guessLang([v.title, subtitle, description].filter(Boolean).join(" "));
  const lang = guessed ?? reported;

  // A editora às vezes vem com o nome do autor ("Epicteto", "ALDO DINUCCI").
  const publisher =
    v.publisher && !authors.some((a) => a.toLowerCase() === v.publisher!.toLowerCase()) ? v.publisher : null;

  const cover = v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail ?? null;

  return {
    title,
    rawTitle: v.title,
    subtitle,
    editionNote,
    authors,
    publisher,
    year: parseYear(v.publishedDate),
    lang,
    langGuessed: guessed !== null && guessed !== reported,
    isbn13,
    pageCount: v.pageCount && v.pageCount > 0 ? v.pageCount : null,
    coverUrl: cover ? cover.replace(/^http:/, "https:").replace(/&edge=curl/, "") : null,
    description,
    refs: { googleBooks: volume.id },
  };
}

export async function fetchGoogleBooks(
  fetchFn: FetchLike,
  query: string,
  { lang, apiKey, timeoutMs }: { lang: string; apiKey: string | null; timeoutMs: number },
): Promise<GoogleSearchResponse> {
  const res = await fetchFn(googleBooksUrl(query, lang, apiKey), { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const hint = res.status === 429 ? " (cota diária esgotada?)" : res.status === 403 ? " (chave inválida ou API não ativada?)" : "";
    throw new Error(`Google Books respondeu HTTP ${res.status}${hint}`);
  }
  return (await res.json()) as GoogleSearchResponse;
}
