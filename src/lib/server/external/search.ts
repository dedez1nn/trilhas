/**
 * Busca externa: consulta Google Books e Open Library em paralelo, normaliza,
 * descarta ruído, junta a mesma edição vinda das duas fontes (pelo ISBN) e
 * agrupa edições que parecem ser da mesma obra.
 *
 * Nada aqui grava obras no banco. Casar com obras existentes é a próxima etapa.
 */
import type { DB } from "../db/client.ts";
import { cachedJson } from "./cache.ts";
import { sameAuthor } from "./clean.ts";
import { fetchGoogleBooks, normalizeGoogleVolume } from "./google-books.ts";
import { fetchOpenLibrary, normalizeOpenLibraryDoc } from "./open-library.ts";
import { collapseSpaces, normalize, relevance, tokens } from "./text.ts";
import type { ExternalEdition, ExternalSearchResult, ExternalWorkGroup, FetchLike } from "./types.ts";

export type ExternalSearchOptions = {
  /** Sem db, não usa cache. */
  db?: Pick<DB, "execute">;
  fetch?: FetchLike;
  googleApiKey?: string | null;
  /** Idioma preferido (ISO 639-1). */
  lang?: string;
  limit?: number;
  timeoutMs?: number;
  cacheTtlMs?: number;
};

/** Abaixo disso o resultado não responde à consulta (medido nas amostras: ruído ficou < 0.35). */
export const MIN_RELEVANCE = 0.5;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function searchExternal(query: string, opts: ExternalSearchOptions = {}): Promise<ExternalSearchResult> {
  const {
    db,
    fetch: fetchFn = fetch as unknown as FetchLike,
    googleApiKey = process.env.GOOGLE_BOOKS_API_KEY ?? null,
    lang = "pt",
    limit = 10,
    timeoutMs = 5000,
    cacheTtlMs = DAY_MS,
  } = opts;

  const q = collapseSpaces(query);
  if (q.length < 2) return { groups: [], warnings: [] };
  const cacheSuffix = `${lang}:${normalize(q)}`;
  const warnings: string[] = [];

  const [google, openLibrary] = await Promise.allSettled([
    googleApiKey
      ? cachedJson(db, `google_books:${cacheSuffix}`, cacheTtlMs, () =>
          fetchGoogleBooks(fetchFn, q, { lang, apiKey: googleApiKey, timeoutMs }),
        )
      : Promise.reject(new Error("GOOGLE_BOOKS_API_KEY não definida, Google Books ignorado")),
    cachedJson(db, `open_library:${cacheSuffix}`, cacheTtlMs, () =>
      fetchOpenLibrary(fetchFn, q, { lang, timeoutMs }),
    ),
  ]);

  const editions: ExternalEdition[] = [];
  if (google.status === "fulfilled") {
    for (const v of google.value.value.items ?? []) {
      const e = normalizeGoogleVolume(v);
      if (e) editions.push(e);
    }
  } else warnings.push(errorMessage(google.reason));

  const fromOpenLibrary: ExternalEdition[] = [];
  if (openLibrary.status === "fulfilled") {
    for (const d of openLibrary.value.value.docs ?? []) {
      const e = normalizeOpenLibraryDoc(d);
      if (e) fromOpenLibrary.push(e);
    }
  } else warnings.push(errorMessage(openLibrary.reason));

  const merged = mergeByIsbn(editions, fromOpenLibrary);
  const relevant = merged
    .map((e) => ({ e, r: relevance(q, [e.title, e.subtitle, ...e.authors].filter(Boolean).join(" ")) }))
    .filter(({ r }) => r >= MIN_RELEVANCE);

  const groups = groupEditions(relevant, lang)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return { groups, warnings };
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") return `tempo esgotado: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/** Mesma edição nas duas fontes: o Google manda, o Open Library completa lacunas. */
export function mergeByIsbn(primary: ExternalEdition[], secondary: ExternalEdition[]): ExternalEdition[] {
  const byIsbn = new Map<string, ExternalEdition>();
  for (const e of primary) if (!byIsbn.has(e.isbn13)) byIsbn.set(e.isbn13, { ...e, refs: { ...e.refs } });
  for (const e of secondary) {
    const existing = byIsbn.get(e.isbn13);
    if (!existing) {
      byIsbn.set(e.isbn13, { ...e, refs: { ...e.refs } });
      continue;
    }
    existing.coverUrl ??= e.coverUrl;
    existing.pageCount ??= e.pageCount;
    existing.year ??= e.year;
    Object.assign(existing.refs, e.refs);
  }
  return [...byIsbn.values()];
}

/** Resumos e guias sobre outro livro ("Resumo - O Obstáculo é o Caminho - Baseado no livro de..."). */
const DERIVATIVE =
  /\b(resumo|resumen|summary|sinopse|guia de estudo|study guide|baseado no livro|basado en el libro|based on the book|an[aá]lise d[eo] livro|an[aá]lise da obra|workbook)\b/i;
export const isDerivative = (e: ExternalEdition) => DERIVATIVE.test(`${e.rawTitle} ${e.subtitle ?? ""}`);

const LEADING_ARTICLES = /^(o|a|os|as|el|la|los|las|the|um|uma)\s+/;

/**
 * Título-base para agrupar: sem subtítulo após ":", sem autor citado
 * ("Meditações de Marco Aurélio" → "meditacoes"), sem artigo inicial.
 */
export function baseTitleKey(title: string, knownAuthors: string[]): string {
  let t = normalize(title).split(":")[0]!;
  for (const author of knownAuthors) {
    const a = normalize(author);
    if (a.length < 3) continue;
    t = t.replace(new RegExp(`\\b(de|do|da|by|of|por)\\s+${escapeRegExp(a)}\\b`, "g"), " ");
    t = t.replace(new RegExp(`\\b${escapeRegExp(a)}\\b`, "g"), " ");
  }
  t = tokens(t).join(" ").replace(LEADING_ARTICLES, "");
  return t || tokens(title).join(" ");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Nomes de pessoas ligados à edição: autores mais autores conhecidos citados no título. */
function peopleTokens(e: ExternalEdition, knownAuthors: string[]): Set<string> {
  const out = new Set<string>();
  for (const a of e.authors) for (const t of tokens(a)) if (t.length >= 4) out.add(t);
  const title = normalize(e.rawTitle);
  for (const a of knownAuthors) if (title.includes(normalize(a))) for (const t of tokens(a)) if (t.length >= 4) out.add(t);
  return out;
}

type Scored = { e: ExternalEdition; r: number };

/**
 * Agrupa por título-base. Duas edições com o mesmo título-base só se juntam se
 * compartilham alguma pessoa (autor ou autor citado no título), ou se uma delas
 * não tem autor nenhum. Evita juntar "Manual" de autores diferentes.
 */
export function groupEditions(items: Scored[], preferredLang: string): ExternalWorkGroup[] {
  const knownAuthors = dedupeNames(items.flatMap(({ e }) => e.authors));
  const buckets: { key: string; people: Set<string>; items: Scored[] }[] = [];

  for (const item of items) {
    const key = baseTitleKey(item.e.title, knownAuthors);
    const people = peopleTokens(item.e, knownAuthors);
    const bucket = buckets.find(
      (b) => b.key === key && (b.people.size === 0 || people.size === 0 || [...people].some((p) => b.people.has(p))),
    );
    if (bucket) {
      bucket.items.push(item);
      for (const p of people) bucket.people.add(p);
    } else buckets.push({ key, people, items: [item] });
  }

  return buckets.map(({ key, items: group }) => {
    const editions = group.map(({ e }) => e);
    const primary = [...editions].sort((a, b) => completeness(b, preferredLang) - completeness(a, preferredLang))[0]!;
    const years = editions.map((e) => e.year).filter((y): y is number => y != null);
    const maxRelevance = Math.max(...group.map(({ r }) => r));
    const hasPreferred = editions.some((e) => e.lang === preferredLang);
    const derivative = editions.every(isDerivative);
    return {
      key,
      title: primary.title,
      authors: majorityAuthors(editions, primary),
      earliestEditionYear: years.length ? Math.min(...years) : null,
      primary,
      editions,
      derivative,
      score: round(
        maxRelevance + 0.1 * Math.log2(editions.length) + (hasPreferred ? 0.1 : 0) - (derivative ? 0.6 : 0),
      ),
    };
  });
}

function completeness(e: ExternalEdition, preferredLang: string): number {
  return (
    (e.lang === preferredLang ? 10 : 0) +
    (e.coverUrl ? 2 : 0) +
    (e.description ? 2 : 0) +
    (e.publisher ? 1 : 0) +
    (e.pageCount ? 1 : 0) +
    (e.authors.length ? 1 : 0) +
    (e.editionNote ? -1 : 0)
  );
}

/**
 * Autores presentes em pelo menos metade das edições do grupo. Tradutores e
 * organizadores aparecem como autores em edições soltas e ficam de fora.
 */
function majorityAuthors(editions: ExternalEdition[], primary: ExternalEdition): string[] {
  const withAuthors = editions.filter((e) => e.authors.length > 0);
  if (withAuthors.length === 0) return [];
  const counts: { name: string; n: number }[] = [];
  for (const e of withAuthors)
    for (const a of e.authors) {
      const c = counts.find((x) => sameAuthor(x.name, a) || normalize(x.name) === normalize(a));
      if (c) c.n++;
      else counts.push({ name: a, n: 1 });
    }
  const majority = counts.filter((c) => c.n * 2 >= withAuthors.length).map((c) => c.name);
  return majority.length ? majority : primary.authors;
}

function dedupeNames(names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) if (!out.some((o) => normalize(o) === normalize(n))) out.push(n);
  return out;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
