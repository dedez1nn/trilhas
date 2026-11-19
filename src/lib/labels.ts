/** Textos de interface compartilhados entre páginas. */

export const STATUS_LABEL = {
  want: "Quero ler",
  reading: "Lendo",
  read: "Lido",
  abandoned: "Abandonei",
} as const;

export type StatusKey = keyof typeof STATUS_LABEL;

export const DIFFICULTY_LABEL = ["", "introdutório", "acessível", "intermediário", "exigente", "avançado"] as const;

const LANG_NAME: Record<string, string> = {
  pt: "português",
  es: "espanhol",
  en: "inglês",
  fr: "francês",
  de: "alemão",
  it: "italiano",
  la: "latim",
  grc: "grego antigo",
  nl: "holandês",
  und: "idioma não informado",
};
export const langName = (code: string) => LANG_NAME[code] ?? code;

/** Ano com a.C. para negativos. */
export const year = (y: number | null | undefined) => (y == null ? "" : y < 0 ? `${-y} a.C.` : String(y));

/** "Marco Aurélio", "Ryan Holiday e Stephen Hanselman", "A, B e C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}

/** 1..10 → "4,5 estrelas". */
export function ratingLabel(r: number | null): string {
  if (r == null) return "";
  const stars = r / 2;
  return `${String(stars).replace(".", ",")} ${stars === 1 ? "estrela" : "estrelas"}`;
}
