/**
 * Busca do catálogo: primeiro o banco; as APIs externas só entram quando o
 * resultado local é fraco. Grupos externos com edição já cadastrada saem da
 * lista externa (a obra já aparece, ou deveria aparecer, nos resultados locais).
 */
import { inArray } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { editions } from "../db/schema.ts";
import { searchExternal, type ExternalSearchOptions } from "../external/search.ts";
import type { ExternalWorkGroup } from "../external/types.ts";
import { searchWorks, type SearchResult } from "../queries/search.ts";

export type CatalogSearchResult = {
  local: SearchResult[];
  external: ExternalWorkGroup[];
  usedExternal: boolean;
  warnings: string[];
};

export type CatalogSearchOptions = Omit<ExternalSearchOptions, "db"> & {
  /** Resultados locais com score a partir disto contam como "bons". */
  strongScore?: number;
  /** Com pelo menos esta quantidade de resultados bons, não consulta APIs. */
  minStrongLocal?: number;
  /** Força a consulta externa (botão "não achei meu livro"). */
  forceExternal?: boolean;
};

export async function searchCatalog(
  db: Pick<DB, "execute" | "select">,
  query: string,
  { strongScore = 0.6, minStrongLocal = 1, forceExternal = false, ...externalOpts }: CatalogSearchOptions = {},
): Promise<CatalogSearchResult> {
  const local = await searchWorks(db, query, { limit: externalOpts.limit ?? 20, lang: externalOpts.lang ?? "pt" });
  const strong = local.filter((r) => r.score >= strongScore);
  if (!forceExternal && strong.length >= minStrongLocal)
    return { local, external: [], usedExternal: false, warnings: [] };

  const { groups, warnings } = await searchExternal(query, { ...externalOpts, db });
  const isbns = groups.flatMap((g) => g.editions.map((e) => e.isbn13));
  const known = isbns.length
    ? new Set(
        (await db.select({ isbn13: editions.isbn13 }).from(editions).where(inArray(editions.isbn13, isbns))).map(
          (r) => r.isbn13,
        ),
      )
    : new Set<string | null>();
  const external = groups.filter((g) => !g.editions.some((e) => known.has(e.isbn13)));
  return { local, external, usedExternal: true, warnings };
}
