/**
 * O que quem não está logado pode ver de uma trilha: os primeiros livros.
 * O resto não sai do servidor; a página recebe só quantos livros há em cada
 * etapa, para desenhar os blocos embaçados.
 */
import type { TrackPage } from "./queries/pages.ts";

export const VISITOR_VISIBLE_BOOKS = 2;

export type VisitorTrack = TrackPage & {
  /** Livros escondidos, por etapa, na ordem da trilha. */
  hidden: { stage: number; count: number }[];
  hiddenTotal: number;
};

export function limitTrackForVisitor(track: TrackPage, visible = VISITOR_VISIBLE_BOOKS): VisitorTrack {
  let left = visible;
  const stages: TrackPage["stages"] = [];
  const hidden: VisitorTrack["hidden"] = [];
  for (const s of track.stages) {
    const shown = s.items.slice(0, Math.max(left, 0));
    left -= shown.length;
    if (shown.length) stages.push({ stage: s.stage, items: shown });
    const rest = s.items.length - shown.length;
    if (rest > 0) hidden.push({ stage: s.stage, count: rest });
  }
  return {
    ...track,
    stages,
    // relações propostas citam os livros pelo título
    proposed: [],
    hidden,
    hiddenTotal: hidden.reduce((n, h) => n + h.count, 0),
  };
}

/** Lista de capas (início, resultado do questionário): só as primeiras para visitantes. */
export function limitCovers(covers: string[], loggedIn: boolean, visible = VISITOR_VISIBLE_BOOKS) {
  return loggedIn ? { covers, hidden: 0 } : { covers: covers.slice(0, visible), hidden: Math.max(covers.length - visible, 0) };
}
