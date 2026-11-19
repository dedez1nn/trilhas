/** Limpeza de títulos compartilhada entre as fontes. */
import { collapseSpaces, fixAllCaps, normalize, tokens } from "./text.ts";

/** Notas de edição que vêm grudadas no título. */
const EDITION_NOTE =
  /\s*[-–—:(]\s*((?:nova\s+)?(?:ed(?:\.|ição|icao|ición|ition)?\s*(?:de\s+)?(?:bolso|bil[ií]ngue|biling[uü]e|luxo|especial|comentada|ilustrada|integral|revista|definitiva|completa)|(?:vers[aã]o|edi[cç][aã]o)\s+bil[ií]ngue|(?:spanish|portuguese|english|special)\s+edition|ed\.?\s+bolso))\s*\)?\s*$/i;

/**
 * Separa "Meditações - Ed. Bolso" em título e nota, tira o autor colado
 * ("Sobre a Brevidade da Vida - Sêneca", "Séneca - Sobre a Brevidade...")
 * e corrige caixa alta. Nunca devolve título vazio.
 */
export function cleanTitle(raw: string, authors: string[]): { title: string; editionNote: string | null } {
  let title = collapseSpaces(raw);
  let editionNote: string | null = null;

  const note = title.match(EDITION_NOTE);
  if (note && note.index! > 0) {
    editionNote = collapseSpaces(note[1]!);
    title = title.slice(0, note.index);
  }

  for (const author of authors) {
    // "<título> - <autor>" e "<autor> - <título>": só com separador explícito,
    // porque "Meditações de Marco Aurélio" pode ser o título real da edição.
    const parts = title.split(/\s+[-–—|]\s+/);
    if (parts.length === 2) {
      const [left, right] = parts as [string, string];
      if (looksLikeAuthor(right, author)) title = left;
      else if (looksLikeAuthor(left, author)) title = right;
    }
  }

  title = fixAllCaps(collapseSpaces(title));
  if (!title) title = collapseSpaces(raw);
  return { title, editionNote };
}

/**
 * O trecho é o autor ou parte do nome dele: "Séneca" para "Lucius Seneca",
 * "Marco Aurélio" para "Marco Aurelio". Todas as palavras do trecho precisam
 * estar no nome.
 */
export function looksLikeAuthor(part: string, author: string): boolean {
  const p = tokens(part);
  const a = new Set(tokens(author).filter((t) => t.length >= 3));
  return p.length > 0 && p.every((t) => a.has(t));
}

/** Variações de grafia do mesmo nome: "Marco Aurelio" ~ "Marco Aurélio" ~ "Aurélio Marco". */
export function sameAuthor(a: string, b: string): boolean {
  const ta = tokens(a).filter((t) => t.length >= 3).sort();
  const tb = tokens(b).filter((t) => t.length >= 3).sort();
  if (ta.length === 0 || tb.length === 0) return false;
  return ta.join(" ") === tb.join(" ");
}

/** Datas de vida no formato de catálogo: "4 A.C.-65 D.C.", "1922-2010", "ca. 50-120 d.C.". */
const LIFE_DATES =
  /,?\s*(?:ca?\.\s*)?\d{1,4}\s*(?:a\.?\s?c\.?|d\.?\s?c\.?|b\.?\s?c\.?|a\.?\s?d\.?)?\s*[-–]\s*(?:\d{1,4}\s*(?:a\.?\s?c\.?|d\.?\s?c\.?|b\.?\s?c\.?|a\.?\s?d\.?)?)?,?/gi;

/** Limpa um nome de autor: datas de vida, espaços, caixa alta. */
export function cleanAuthorName(raw: string): string {
  return fixAllCaps(collapseSpaces(raw.replace(LIFE_DATES, " ")).replace(/^[,.\s]+|[,\s]+$/g, ""));
}

/** Remove nomes repetidos ("Marco Aurélio" e "MARCO AURELIO") mantendo o primeiro. */
export function dedupeAuthors(authors: string[]): string[] {
  const out: string[] = [];
  for (const raw of authors) {
    const name = cleanAuthorName(raw);
    if (!name) continue;
    if (!out.some((existing) => sameAuthor(existing, name) || normalize(existing) === normalize(name))) out.push(name);
  }
  return out;
}

/** Ano a partir de "2020-10-07", "2020-10", "2020" ou "c. 1995". */
export function parseYear(date: string | number | null | undefined): number | null {
  if (date == null) return null;
  const m = String(date).match(/\d{4}/);
  return m ? Number(m[0]) : null;
}

/** Alguma pessoa em comum entre duas listas, aceitando grafias e nomes parciais. */
export function authorsOverlap(a: string[], b: string[]): boolean {
  return a.some((x) =>
    b.some(
      (y) =>
        normalize(x) === normalize(y) || sameAuthor(x, y) || looksLikeAuthor(x, y) || looksLikeAuthor(y, x),
    ),
  );
}
