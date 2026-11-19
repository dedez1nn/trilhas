/** Utilitários de texto para limpar e comparar metadados vindos de APIs externas. */

/** Minúsculo e sem acento. Equivalente ao normalize_search() do banco. */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Palavras normalizadas, sem pontuação. */
export function tokens(s: string): string[] {
  return normalize(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

const STOPWORDS = new Set(
  // pt, es, en: só o suficiente para não pesar na relevância
  (
    "a o e os as um uma uns umas de da do das dos em no na nos nas para por com sem sobre ao aos " +
    "el la los las y del en un una con sin al " +
    "the an and of in on for to with by"
  ).split(" "),
);
export const isStopword = (t: string) => STOPWORDS.has(t);

/** Trigramas de uma palavra, com o mesmo preenchimento do pg_trgm ("  pal" ... "vra "). */
function trigrams(word: string): Set<string> {
  const padded = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  return out;
}

/** Similaridade de Jaccard entre os trigramas de duas palavras (0..1). */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const ta = trigrams(a);
  const tb = trigrams(b);
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/**
 * Quanto `text` responde a `query` (0..1): média, para cada palavra relevante da
 * consulta, da melhor similaridade com alguma palavra do texto. Prefixo de 4+
 * letras conta como acerto ("estoic" acha "estoicismo").
 */
export function relevance(query: string, text: string): number {
  let q = tokens(query).filter((t) => t.length >= 3 && !isStopword(t));
  if (q.length === 0) q = tokens(query);
  if (q.length === 0) return 0;
  const t = tokens(text);
  if (t.length === 0) return 0;
  let sum = 0;
  for (const qt of q) {
    let best = 0;
    for (const tt of t) {
      const s = qt.length >= 4 && tt.startsWith(qt) ? 1 : wordSimilarity(qt, tt);
      if (s > best) best = s;
      if (best === 1) break;
    }
    sum += best;
  }
  return sum / q.length;
}

// ---------------------------------------------------------------------------
// Limpeza
// ---------------------------------------------------------------------------

export function collapseSpaces(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Remove tags e entidades HTML simples (o Google Books às vezes manda <p>, <b>, <br>). */
export function stripHtml(s: string): string {
  return collapseSpaces(
    s
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/p>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">"),
  );
}

const LOWER_IN_TITLE = new Set([...STOPWORDS, "ou"]);

/**
 * "MEDITAÇÕES" → "Meditações". Só mexe em textos quase todos em caixa alta,
 * para não estragar nomes próprios de títulos já bem escritos.
 */
export function fixAllCaps(s: string): string {
  const letters = s.match(/\p{L}/gu) ?? [];
  if (letters.length < 3) return s;
  const upper = letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length;
  if (upper / letters.length < 0.8) return s;
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && LOWER_IN_TITLE.has(normalize(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

// ---------------------------------------------------------------------------
// ISBN
// ---------------------------------------------------------------------------

export function isValidIsbn13(isbn: string): boolean {
  if (!/^97[89]\d{10}$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(isbn[12]);
}

export function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (isbn[i] === "X" ? 10 : Number(isbn[i])) * (10 - i);
  return sum % 11 === 0;
}

/** Converte ISBN-10 em ISBN-13 (prefixo 978). Devolve null se o ISBN-10 for inválido. */
export function isbn10to13(isbn10: string): string | null {
  const clean = isbn10.replace(/[-\s]/g, "").toUpperCase();
  if (!isValidIsbn10(clean)) return null;
  const base = `978${clean.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 === 0 ? 1 : 3);
  return base + ((10 - (sum % 10)) % 10);
}

/** Primeiro ISBN-13 válido de uma lista mista de ISBN-10 e ISBN-13. */
export function pickIsbn13(candidates: Iterable<string>): string | null {
  const list = [...candidates].map((c) => c.replace(/[-\s]/g, "").toUpperCase());
  for (const c of list) if (c.length === 13 && isValidIsbn13(c)) return c;
  for (const c of list) if (c.length === 10) {
    const converted = isbn10to13(c);
    if (converted) return converted;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Idioma
// ---------------------------------------------------------------------------

/** Códigos que as APIs usam → ISO 639-1. */
const LANG_ALIASES: Record<string, string> = {
  "pt-br": "pt", "pt-pt": "pt", por: "pt",
  eng: "en", "en-us": "en", "en-gb": "en",
  spa: "es", lat: "la", fre: "fr", fra: "fr", ger: "de", deu: "de", ita: "it", dut: "nl", nld: "nl", grc: "grc",
};

export function normalizeLang(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.toLowerCase();
  return LANG_ALIASES[c] ?? c.split("-")[0] ?? null;
}

/** Palavras frequentes e exclusivas (entre os três idiomas) de cada língua. */
const LANG_WORDS: Record<"pt" | "es" | "en", Set<string>> = {
  pt: new Set("não que uma seu sua seus suas pelo pela também você mais é são foi dos das ao nas nos isso este esta".split(" ")),
  es: new Set("el los las del una su sus también usted más es son fue y al este esta esto muy".split(" ")),
  en: new Set("the and of is are with this that his her was by from it".split(" ")),
};
/** Sufixos típicos: -ção/-ções em pt, -ción/-ciones em es. */
const LANG_SUFFIXES: Record<"pt" | "es" | "en", RegExp> = { pt: /ç(ão|ões)$/, es: /ci(ón|ones)$/, en: /tion$/ };
/** Letras exclusivas: ã e õ só em pt; ñ, ¿ e ¡ só em es. */
const LANG_CHARS: Record<"pt" | "es" | "en", RegExp> = { pt: /[ãõ]/g, es: /[ñ¿¡]/g, en: /(?!)/g };

/**
 * Adivinha o idioma do texto entre pt, es e en. Devolve null se não houver
 * sinal suficiente. Serve para corrigir o campo de idioma das APIs, que erra
 * muito (edições brasileiras marcadas como "en" ou "es").
 */
export function guessLang(text: string): "pt" | "es" | "en" | null {
  const lower = text.toLowerCase();
  const words = lower.split(/[^\p{L}]+/u).filter(Boolean);
  const langs = ["pt", "es", "en"] as const;
  const scores = langs.map((l) => {
    let score = (lower.match(LANG_CHARS[l])?.length ?? 0) * 3;
    for (const w of words) {
      if (LANG_WORDS[l].has(w)) score += 1;
      else if (LANG_SUFFIXES[l].test(w)) score += 2;
    }
    return [l, score] as const;
  });
  scores.sort((a, b) => b[1] - a[1]);
  const [first, second] = scores;
  if (!first || first[1] < 3) return null;
  if (second && first[1] < second[1] * 2) return null;
  return first[0];
}

/**
 * Similaridade entre dois títulos (0..1), simétrica, ignorando stopwords:
 * "Sobre a Ira" e "Sobre a Brevidade da Vida" não se parecem só por
 * compartilharem "sobre a".
 */
export function titleSimilarity(a: string, b: string): number {
  return (relevance(a, b) + relevance(b, a)) / 2;
}
