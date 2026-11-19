/**
 * Formato das trilhas curadas em content/trilhas/*.ts.
 *
 * Título, autores, ano e idioma original vêm daqui, não das APIs (que erram
 * muito nisso). As APIs só trazem as edições. Relações entram como propostas
 * e só aparecem no site depois de `npm run trilhas -- publicar <slug>`.
 */

export type ThemeDef = { slug: string; name: string; description?: string; parent?: { slug: string; name: string } };

export type WorkDef = {
  /** Slug desejado; se já existir obra equivalente no banco, usa a dela. */
  slug: string;
  /** Título em português, como é conhecido no Brasil. */
  title: string;
  authors: string[];
  /** Ano da primeira publicação (negativo = a.C.). */
  year: number;
  /** Idioma original (ISO 639-1). */
  lang: string;
  /** Dificuldade dentro do tema da trilha, 1..5. */
  difficulty: 1 | 2 | 3 | 4 | 5;
  isFiction: boolean;
  description: string;
  /** Busca no Google Books, se título + sobrenome do autor não bastar. */
  query?: string;
  /** Correções de dados errados nas APIs, por ISBN (conferidas à mão). */
  editionFixes?: { isbn13: string; title?: string; lang?: string }[];
};

export type EdgeDef = {
  from: string;
  to: string;
  type: "prerequisite" | "deepens" | "counterpoint" | "same_universe" | "series_next";
  rationale: string;
};

export type StageDef = { work: string; optional?: boolean; note?: string }[];

export type TrackDef = {
  slug: string;
  title: string;
  description: string;
  theme: ThemeDef;
  works: WorkDef[];
  edges: EdgeDef[];
  /** stages[0] é a etapa 1. */
  stages: StageDef[];
};

/** Erros de consistência de uma trilha, antes de tocar no banco. */
export function validateTrack(t: TrackDef): string[] {
  const errors: string[] = [];
  const slugs = new Set(t.works.map((w) => w.slug));
  if (slugs.size !== t.works.length) errors.push("obra repetida em works");

  const stageOf = new Map<string, number>();
  t.stages.forEach((stage, i) =>
    stage.forEach((item) => {
      if (!slugs.has(item.work)) errors.push(`etapa ${i + 1}: obra desconhecida "${item.work}"`);
      if (stageOf.has(item.work)) errors.push(`"${item.work}" aparece em duas etapas`);
      stageOf.set(item.work, i + 1);
    }),
  );
  for (const w of t.works) if (!stageOf.has(w.slug)) errors.push(`"${w.slug}" não está em nenhuma etapa`);

  for (const e of t.edges) {
    if (!slugs.has(e.from)) errors.push(`aresta: obra desconhecida "${e.from}"`);
    if (!slugs.has(e.to)) errors.push(`aresta: obra desconhecida "${e.to}"`);
    if (e.from === e.to) errors.push(`aresta de "${e.from}" para ela mesma`);
    if (e.type === "prerequisite") {
      const a = stageOf.get(e.from);
      const b = stageOf.get(e.to);
      if (a && b && a >= b) errors.push(`"${e.from}" (etapa ${a}) é prerrequisito de "${e.to}" (etapa ${b})`);
    }
  }

  // ciclo entre prerrequisitos da própria trilha
  const next = new Map<string, string[]>();
  for (const e of t.edges.filter((x) => x.type === "prerequisite")) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  const visit = (node: string, path: string[]): void => {
    if (path.includes(node)) {
      errors.push(`ciclo de prerrequisitos: ${[...path, node].join(" → ")}`);
      return;
    }
    for (const n of next.get(node) ?? []) visit(n, [...path, node]);
  };
  for (const s of slugs) visit(s, []);

  return [...new Set(errors)];
}
