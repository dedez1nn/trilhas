/**
 * Junção de obras duplicadas e fila de revisão.
 *
 * `mergeWorks(keep, remove)` move tudo que aponta para `remove` para `keep`,
 * resolvendo conflitos, e apaga `remove`. Tudo numa transação: se algo não
 * puder ser resolvido (ciclo de prerrequisitos), nada muda.
 */
import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { readingEntries, workDuplicateCandidates, workMerges, works } from "../db/schema.ts";
import { trackViolations, type TrackViolation } from "../queries/graph.ts";
import type { Conn, Tx } from "./import.ts";

export class MergeError extends Error {}
export class MergeCycleError extends MergeError {}

export type MergeSummary = {
  editionsMoved: number;
  authorsCopied: number;
  themesMoved: number;
  readingEntriesMoved: number;
  /** Mesmo usuário com leitura nas duas obras: ficou uma só. */
  readingConflictsResolved: number;
  edgesMoved: number;
  /** Arestas entre as duas obras, que virariam laço. */
  edgesSelfLoopsRemoved: number;
  /** Arestas que ficariam iguais a outra já existente. */
  edgesDuplicatesRemoved: number;
  trackItemsMoved: number;
  /** Mesmo trilho com as duas obras: ficou o estágio mais cedo. */
  trackItemsCollapsed: number;
  fieldsFilled: string[];
};

export type MergeResult = {
  keptWorkId: number;
  keptSlug: string;
  removedSlug: string;
  summary: MergeSummary;
  /** Trilhos que, depois da junção, têm prerrequisito fora de ordem. Não bloqueia. */
  trackViolations: { trackId: number; violations: TrackViolation[] }[];
};

type Status = (typeof readingEntries.$inferSelect)["status"];
/** Status mais avançado vence quando o mesmo usuário leu as duas "obras". */
const STATUS_RANK: Record<Status, number> = { want: 0, abandoned: 1, reading: 2, read: 3 };
const EDGE_STATUS_RANK = { rejected: 0, proposed: 1, approved: 2 } as const;

const count = (rows: unknown[]) => rows.length;

export async function mergeWorks(
  conn: Conn,
  keepId: number,
  removeId: number,
  { mergedBy = null }: { mergedBy?: number | null } = {},
): Promise<MergeResult> {
  if (keepId === removeId) throw new MergeError("não dá para juntar uma obra com ela mesma");

  return (conn as DB).transaction(async (tx) => {
    // Mesmo lock da importação: ninguém importa para a obra que está sumindo.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('catalog_import'))`);
    const [keep] = await tx.select().from(works).where(eq(works.id, keepId)).for("update");
    const [remove] = await tx.select().from(works).where(eq(works.id, removeId)).for("update");
    if (!keep || !remove) throw new MergeError(`obra ${!keep ? keepId : removeId} não existe`);

    const summary: MergeSummary = {
      editionsMoved: 0, authorsCopied: 0, themesMoved: 0, readingEntriesMoved: 0,
      readingConflictsResolved: 0, edgesMoved: 0, edgesSelfLoopsRemoved: 0,
      edgesDuplicatesRemoved: 0, trackItemsMoved: 0, trackItemsCollapsed: 0, fieldsFilled: [],
    };
    const K = keepId;
    const R = removeId;

    // Edições (os triggers atualizam o search_text das duas obras)
    summary.editionsMoved = count(
      await tx.execute(sql`UPDATE editions SET work_id = ${K} WHERE work_id = ${R} RETURNING id`),
    );

    // Autores: obra curada mantém os seus; só herda se não tiver nenhum.
    summary.authorsCopied = count(
      await tx.execute(sql`
        INSERT INTO work_authors (work_id, author_id)
        SELECT ${K}, author_id FROM work_authors
        WHERE work_id = ${R} AND NOT EXISTS (SELECT 1 FROM work_authors WHERE work_id = ${K})
        ON CONFLICT DO NOTHING RETURNING author_id`),
    );

    // Temas: os da obra que fica têm prioridade (dificuldade já curada).
    summary.themesMoved = count(
      await tx.execute(sql`
        INSERT INTO work_themes (work_id, theme_id, difficulty, relevance)
        SELECT ${K}, theme_id, difficulty, relevance FROM work_themes WHERE work_id = ${R}
        ON CONFLICT DO NOTHING RETURNING theme_id`),
    );

    await mergeReadingEntries(tx, K, R, summary);
    await mergeEdges(tx, K, R, summary);
    const touchedTracks = await mergeTrackItems(tx, K, R, summary);

    // Candidatas a duplicata: o par resolvido some; as outras passam para a obra que fica.
    await tx.execute(sql`
      DELETE FROM work_duplicate_candidates
      WHERE (work_id = ${K} AND candidate_work_id = ${R}) OR (work_id = ${R} AND candidate_work_id = ${K})`);
    await tx.execute(sql`
      UPDATE work_duplicate_candidates c SET work_id = ${K}
      WHERE c.work_id = ${R} AND NOT EXISTS (
        SELECT 1 FROM work_duplicate_candidates x
        WHERE (x.work_id = ${K} AND x.candidate_work_id = c.candidate_work_id)
           OR (x.candidate_work_id = ${K} AND x.work_id = c.candidate_work_id))`);
    await tx.execute(sql`
      UPDATE work_duplicate_candidates c SET candidate_work_id = ${K}
      WHERE c.candidate_work_id = ${R} AND NOT EXISTS (
        SELECT 1 FROM work_duplicate_candidates x
        WHERE (x.work_id = c.work_id AND x.candidate_work_id = ${K})
           OR (x.candidate_work_id = c.work_id AND x.work_id = ${K}))`);
    // O que sobrou apontando para R (pares que ficariam repetidos) cai no CASCADE.

    // Campos vazios da obra que fica são completados pela removida.
    const fill: Partial<typeof works.$inferInsert> = {};
    for (const f of ["description", "pageCount", "firstPublished", "originalLang", "isFiction"] as const)
      if (keep[f] == null && remove[f] != null) {
        (fill as Record<string, unknown>)[f] = remove[f];
        summary.fieldsFilled.push(f);
      }
    if (keep.openlibraryId == null && remove.openlibraryId != null) {
      // unique: libera na removida antes de passar para a que fica
      await tx.update(works).set({ openlibraryId: null }).where(eq(works.id, R));
      fill.openlibraryId = remove.openlibraryId;
      summary.fieldsFilled.push("openlibraryId");
    }
    if (Object.keys(fill).length) await tx.update(works).set(fill).where(eq(works.id, K));

    // Links antigos: redirecionamentos para R (de junções anteriores) e o slug de R.
    await tx.execute(sql`UPDATE work_slug_redirects SET work_id = ${K} WHERE work_id = ${R}`);
    await tx.execute(sql`INSERT INTO work_slug_redirects (slug, work_id) VALUES (${remove.slug}, ${K})`);

    await tx.delete(works).where(eq(works.id, R));
    await tx.insert(workMerges).values({
      keptWorkId: K,
      removedWorkId: R,
      removedSlug: remove.slug,
      removedTitle: remove.title,
      summary,
      mergedBy,
    });

    const violations: MergeResult["trackViolations"] = [];
    for (const trackId of touchedTracks) {
      const v = await trackViolations(tx, trackId);
      if (v.length) violations.push({ trackId, violations: v });
    }

    return { keptWorkId: K, keptSlug: keep.slug, removedSlug: remove.slug, summary, trackViolations: violations };
  });
}

async function mergeReadingEntries(tx: Tx, K: number, R: number, summary: MergeSummary) {
  const both = await tx.execute<{ user_id: number }>(sql`
    SELECT r.user_id::int AS user_id FROM reading_entries r
    JOIN reading_entries k ON k.user_id = r.user_id AND k.work_id = ${K}
    WHERE r.work_id = ${R}`);

  for (const { user_id } of both) {
    const [k] = await tx.select().from(readingEntries).where(and(eq(readingEntries.userId, user_id), eq(readingEntries.workId, K)));
    const [r] = await tx.select().from(readingEntries).where(and(eq(readingEntries.userId, user_id), eq(readingEntries.workId, R)));
    if (!k || !r) continue;
    const [winner, loser] = STATUS_RANK[r.status] > STATUS_RANK[k.status] ? [r, k] : [k, r];
    await tx.delete(readingEntries).where(eq(readingEntries.id, loser.id));
    await tx
      .update(readingEntries)
      .set({
        workId: K,
        rating: winner.rating ?? loser.rating,
        review: winner.review ?? loser.review,
        startedAt: winner.startedAt ?? loser.startedAt,
        finishedAt: winner.finishedAt ?? loser.finishedAt,
        editionId: winner.editionId ?? loser.editionId,
      })
      .where(eq(readingEntries.id, winner.id));
    summary.readingConflictsResolved++;
  }

  summary.readingEntriesMoved = count(
    await tx.execute(sql`UPDATE reading_entries SET work_id = ${K} WHERE work_id = ${R} RETURNING id`),
  );
}

async function mergeEdges(tx: Tx, K: number, R: number, summary: MergeSummary) {
  summary.edgesSelfLoopsRemoved = count(
    await tx.execute(sql`
      DELETE FROM work_edges
      WHERE (from_work_id = ${K} AND to_work_id = ${R}) OR (from_work_id = ${R} AND to_work_id = ${K})
      RETURNING id`),
  );

  // Aresta de R que, trocando R por K, fica igual a uma existente: fica a de status melhor.
  const dupes = await tx.execute<{ moved_id: number; moved_status: keyof typeof EDGE_STATUS_RANK; existing_id: number; existing_status: keyof typeof EDGE_STATUS_RANK }>(sql`
    SELECT m.id::int AS moved_id, m.status AS moved_status, e.id::int AS existing_id, e.status AS existing_status
    FROM work_edges m
    JOIN work_edges e
      ON e.from_work_id = CASE WHEN m.from_work_id = ${R} THEN ${K} ELSE m.from_work_id END
     AND e.to_work_id   = CASE WHEN m.to_work_id   = ${R} THEN ${K} ELSE m.to_work_id END
     AND e.type = m.type
     AND e.theme_id IS NOT DISTINCT FROM m.theme_id
     AND e.id <> m.id
    WHERE m.from_work_id = ${R} OR m.to_work_id = ${R}`);
  for (const d of dupes) {
    const dropMoved = EDGE_STATUS_RANK[d.moved_status] <= EDGE_STATUS_RANK[d.existing_status];
    await tx.execute(sql`DELETE FROM work_edges WHERE id = ${dropMoved ? d.moved_id : d.existing_id}`);
    summary.edgesDuplicatesRemoved++;
  }

  summary.edgesMoved =
    count(await tx.execute(sql`UPDATE work_edges SET from_work_id = ${K} WHERE from_work_id = ${R} RETURNING id`)) +
    count(await tx.execute(sql`UPDATE work_edges SET to_work_id = ${K} WHERE to_work_id = ${R} RETURNING id`));

  // Juntar A e B quando existe A → X → B cria K → X → K.
  const [cycle] = await tx.execute<{ path: string }>(sql`
    WITH RECURSIVE reach AS (
      SELECT e.to_work_id AS id, ARRAY[${K}::bigint, e.to_work_id] AS path
      FROM work_edges e WHERE e.from_work_id = ${K} AND e.type = 'prerequisite' AND e.status = 'approved'
      UNION ALL
      SELECT e.to_work_id, r.path || e.to_work_id
      FROM work_edges e JOIN reach r ON e.from_work_id = r.id
      WHERE e.type = 'prerequisite' AND e.status = 'approved' AND r.id <> ${K} AND NOT e.to_work_id = ANY(r.path[2:])
    )
    SELECT (SELECT string_agg(w.slug, ' → ' ORDER BY ord) FROM unnest(path) WITH ORDINALITY AS p(id, ord) JOIN works w ON w.id = p.id) AS path
    FROM reach WHERE id = ${K} LIMIT 1`);
  if (cycle) throw new MergeCycleError(`a junção criaria um ciclo de prerrequisitos: ${cycle.path}`);
}

/** Devolve os trilhos que contêm a obra que fica, para checar a ordem depois. */
async function mergeTrackItems(tx: Tx, K: number, R: number, summary: MergeSummary): Promise<number[]> {
  summary.trackItemsCollapsed = count(
    await tx.execute(sql`
      UPDATE track_items k SET
        stage = LEAST(k.stage, r.stage),
        is_optional = k.is_optional AND r.is_optional,
        note = COALESCE(k.note, r.note)
      FROM track_items r
      WHERE k.track_id = r.track_id AND k.work_id = ${K} AND r.work_id = ${R}
      RETURNING k.track_id`),
  );
  await tx.execute(sql`
    DELETE FROM track_items r USING track_items k
    WHERE r.work_id = ${R} AND k.work_id = ${K} AND k.track_id = r.track_id`);
  summary.trackItemsMoved = count(
    await tx.execute(sql`UPDATE track_items SET work_id = ${K} WHERE work_id = ${R} RETURNING track_id`),
  );
  const tracks = await tx.execute<{ track_id: number }>(sql`
    SELECT DISTINCT track_id::int AS track_id FROM track_items WHERE work_id = ${K}`);
  return tracks.map((t) => t.track_id);
}

// ---------------------------------------------------------------------------
// Fila de revisão
// ---------------------------------------------------------------------------

export type WorkStats = {
  id: number;
  slug: string;
  title: string;
  authors: string[];
  editions: number;
  readers: number;
  /** Aparece em trilho ou tem aresta aprovada: foi curada. */
  curated: boolean;
};

export type DuplicateQueueItem = {
  id: number;
  score: number;
  reason: string;
  createdAt: Date;
  work: WorkStats;
  candidate: WorkStats;
  /** Qual das duas manter: curada > mais leitores > mais edições > mais antiga. */
  suggestedKeepId: number;
};

const statsSql = (alias: string) => sql.raw(`
  json_build_object(
    'id', ${alias}.id::int, 'slug', ${alias}.slug, 'title', ${alias}.title,
    'authors', coalesce((SELECT json_agg(a.name ORDER BY a.name) FROM work_authors wa JOIN authors a ON a.id = wa.author_id WHERE wa.work_id = ${alias}.id), '[]'),
    'editions', (SELECT count(*)::int FROM editions e WHERE e.work_id = ${alias}.id),
    'readers', (SELECT count(*)::int FROM reading_entries r WHERE r.work_id = ${alias}.id),
    'curated', EXISTS (SELECT 1 FROM track_items t WHERE t.work_id = ${alias}.id)
            OR EXISTS (SELECT 1 FROM work_edges g WHERE (g.from_work_id = ${alias}.id OR g.to_work_id = ${alias}.id) AND g.status = 'approved')
  )`);

export async function listDuplicateQueue(
  db: Pick<DB, "execute">,
  { limit = 50, id }: { limit?: number; id?: number } = {},
): Promise<DuplicateQueueItem[]> {
  const rows = await db.execute<{ id: number; score: number; reason: string; created_at: string; work: WorkStats; candidate: WorkStats }>(sql`
    SELECT c.id::int AS id, c.score, c.reason, c.created_at,
      ${statsSql("w")} AS work, ${statsSql("o")} AS candidate
    FROM work_duplicate_candidates c
    JOIN works w ON w.id = c.work_id
    JOIN works o ON o.id = c.candidate_work_id
    WHERE c.status = 'pending' ${id === undefined ? sql`` : sql`AND c.id = ${id}`}
    ORDER BY c.score DESC, c.id
    LIMIT ${limit}`);
  return rows.map((r) => ({
    id: r.id,
    score: r.score,
    reason: r.reason,
    createdAt: new Date(r.created_at),
    work: r.work,
    candidate: r.candidate,
    suggestedKeepId: suggestKeep(r.work, r.candidate).id,
  }));
}

export function suggestKeep(a: WorkStats, b: WorkStats): WorkStats {
  const key = (w: WorkStats) => [w.curated ? 1 : 0, w.readers, w.editions, -w.id];
  const ka = key(a);
  const kb = key(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i]! > kb[i]! ? a : b;
  return a;
}

/** Não é duplicata: some da fila e não volta. */
export async function dismissDuplicate(db: Pick<DB, "update">, candidateId: number, reviewerId: number | null) {
  const rows = await db
    .update(workDuplicateCandidates)
    .set({ status: "dismissed", reviewedBy: reviewerId })
    .where(and(eq(workDuplicateCandidates.id, candidateId), eq(workDuplicateCandidates.status, "pending")))
    .returning({ id: workDuplicateCandidates.id });
  if (!rows.length) throw new MergeError(`candidata ${candidateId} não existe ou já foi revisada`);
}

/** É duplicata: junta as duas, mantendo `keepId` ou a sugerida. */
export async function confirmDuplicate(
  conn: Conn,
  candidateId: number,
  { reviewerId = null, keepId }: { reviewerId?: number | null; keepId?: number } = {},
): Promise<MergeResult> {
  const [item] = await listDuplicateQueue(conn as DB, { id: candidateId });
  if (!item) throw new MergeError(`candidata ${candidateId} não existe ou já foi revisada`);
  const keep = keepId ?? item.suggestedKeepId;
  if (keep !== item.work.id && keep !== item.candidate.id)
    throw new MergeError(`a obra ${keep} não faz parte da candidata ${candidateId}`);
  const remove = keep === item.work.id ? item.candidate.id : item.work.id;
  return mergeWorks(conn, keep, remove, { mergedBy: reviewerId });
}

/** Slug atual ou de obra já juntada a outra. */
export async function resolveWorkSlug(db: Pick<DB, "execute">, slug: string) {
  const [row] = await db.execute<{ id: number; slug: string; redirected: boolean }>(sql`
    SELECT w.id::int AS id, w.slug, false AS redirected FROM works w WHERE w.slug = ${slug}
    UNION ALL
    SELECT w.id::int, w.slug, true FROM work_slug_redirects r JOIN works w ON w.id = r.work_id WHERE r.slug = ${slug}
    LIMIT 1`);
  return row ?? null;
}
