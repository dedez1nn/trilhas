import { sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";

type Executor = Pick<DB, "execute">;

export type SearchResult = {
  id: number;
  slug: string;
  /** Título canônico da obra. */
  title: string;
  /** Título da edição no idioma preferido, se houver. */
  localTitle: string | null;
  authors: string[];
  firstPublished: number | null;
  coverUrl: string | null;
  score: number;
};

export type SearchOptions = {
  limit?: number;
  /** Idioma preferido: obras com edição nele sobem no ranking. */
  lang?: string;
};

/** Consultas mais curtas que isso geram trigramas demais e resultado inútil. */
const MIN_QUERY_LENGTH = 2;

/**
 * Busca obras por título (canônico ou de qualquer edição) e autor.
 * Ignora acentos e maiúsculas e tolera erros de digitação via pg_trgm.
 *
 * Candidatos: `q <% search_text` (similaridade por palavra acima do limiar,
 * migration 0004) ou substring exata, ambos atendidos pelo índice GIN.
 * Ranking: casar com o título pesa mais que casar com o autor; edição no
 * idioma preferido dá um bônus pequeno, só para desempate.
 */
export async function searchWorks(
  db: Executor,
  query: string,
  { limit = 20, lang = "pt" }: SearchOptions = {},
): Promise<SearchResult[]> {
  const q = query.trim();
  if (q.length < MIN_QUERY_LENGTH) return [];

  // Escapa curingas do LIKE antes de normalizar (normalize_search preserva \, % e _).
  const likePattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;

  const rows = await db.execute<SearchResult>(sql`
    WITH params AS (
      SELECT normalize_search(${q}) AS q, normalize_search(${likePattern}) AS pattern
    ),
    candidates AS (
      SELECT w.id, w.slug, w.title, w.first_published,
        (SELECT e.title FROM editions e
          WHERE e.work_id = w.id AND e.lang = ${lang} AND e.title IS NOT NULL
          ORDER BY e.id LIMIT 1) AS local_title,
        word_similarity(p.q, w.search_text) AS text_sim,
        word_similarity(p.q, normalize_search(w.title)) AS title_sim
      FROM works w, params p
      WHERE p.q <% w.search_text OR w.search_text LIKE p.pattern
    )
    SELECT
      c.id::int AS id,
      c.slug,
      c.title,
      c.local_title AS "localTitle",
      c.first_published AS "firstPublished",
      (SELECT e.cover_url FROM editions e WHERE e.work_id = c.id AND e.cover_url IS NOT NULL
        ORDER BY (e.lang = ${lang}) DESC, e.published_year DESC NULLS LAST, e.id LIMIT 1) AS "coverUrl",
      coalesce(
        (SELECT array_agg(a.name ORDER BY a.name) FROM work_authors wa
          JOIN authors a ON a.id = wa.author_id WHERE wa.work_id = c.id),
        '{}'
      ) AS authors,
      round((
        greatest(
          c.title_sim,
          coalesce(word_similarity((SELECT q FROM params), normalize_search(c.local_title)), 0),
          0.8 * c.text_sim
        ) + CASE WHEN c.local_title IS NOT NULL THEN 0.05 ELSE 0 END
      )::numeric, 3)::float AS score
    FROM candidates c
    ORDER BY score DESC, c.title
    LIMIT ${limit}
  `);
  return [...rows];
}
