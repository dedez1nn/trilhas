import { sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";

type Executor = Pick<DB, "execute">;

/**
 * Busca `key` no cache; se não houver entrada mais nova que `ttlMs`, chama
 * `fetcher` e grava. Só respostas bem-sucedidas são gravadas. Sem `db`,
 * chama `fetcher` direto.
 */
export async function cachedJson<T>(
  db: Executor | undefined,
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<{ value: T; cached: boolean }> {
  if (!db) return { value: await fetcher(), cached: false };

  const hit = await db.execute<{ payload: T }>(sql`
    SELECT payload FROM external_cache
    WHERE key = ${key} AND fetched_at > now() - make_interval(secs => ${ttlMs / 1000})
  `);
  if (hit[0]) return { value: hit[0].payload, cached: true };

  const value = await fetcher();
  await db.execute(sql`
    INSERT INTO external_cache (key, payload) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
    ON CONFLICT (key) DO UPDATE SET payload = excluded.payload, fetched_at = now()
  `);
  return { value, cached: false };
}
