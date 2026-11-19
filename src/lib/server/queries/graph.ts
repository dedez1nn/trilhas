import { eq, sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { workEdges } from "../db/schema.ts";

/** Qualquer coisa que execute SQL: o db ou uma transação. */
type Executor = Pick<DB, "execute">;

/**
 * Uma aresta `prerequisite` A → B cria ciclo se A já é alcançável a partir de B
 * pelas arestas aprovadas.
 */
export async function createsCycle(db: Executor, fromWorkId: number, toWorkId: number): Promise<boolean> {
  const rows = await db.execute<{ creates_cycle: boolean }>(sql`
    WITH RECURSIVE reach AS (
      SELECT ${toWorkId}::bigint AS id
      UNION
      SELECT e.to_work_id
      FROM work_edges e JOIN reach r ON e.from_work_id = r.id
      WHERE e.type = 'prerequisite' AND e.status = 'approved'
    )
    SELECT EXISTS (SELECT 1 FROM reach WHERE id = ${fromWorkId}) AS creates_cycle
  `);
  return rows[0]?.creates_cycle ?? false;
}

export class CycleError extends Error {}

/** Aprova uma aresta. Prerrequisitos são recusados se quebrarem o DAG. */
export async function approveEdge(db: DB, edgeId: number, reviewerId: number) {
  return db.transaction(async (tx) => {
    const [edge] = await tx.select().from(workEdges).where(eq(workEdges.id, edgeId)).for("update");
    if (!edge) throw new Error(`aresta ${edgeId} não existe`);

    if (edge.type === "prerequisite") {
      // Serializa aprovações de prerrequisitos: duas arestas aprovadas ao mesmo
      // tempo (A→B e B→A) passariam cada uma na checagem isolada.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('work_edges_prerequisite'))`);
      if (await createsCycle(tx, edge.fromWorkId, edge.toWorkId)) {
        throw new CycleError(`aresta ${edgeId} criaria um ciclo de prerrequisitos`);
      }
    }

    await tx
      .update(workEdges)
      .set({ status: "approved", reviewedBy: reviewerId })
      .where(eq(workEdges.id, edgeId));
  });
}

export type MissingPrerequisite = { id: number; slug: string; title: string; depth: number };

/**
 * "Quero ler X, o que falta antes?"
 * Retorna os prerrequisitos (diretos e indiretos) ainda não lidos pelo usuário,
 * do mais distante para o mais próximo. `max(depth)` coloca um livro alcançado
 * por dois caminhos na posição mais cedo necessária.
 */
export async function missingPrerequisites(
  db: Executor,
  userId: number,
  targetWorkId: number,
): Promise<MissingPrerequisite[]> {
  const rows = await db.execute<MissingPrerequisite>(sql`
    WITH RECURSIVE prereqs AS (
      SELECT from_work_id AS work_id, 1 AS depth
      FROM work_edges
      WHERE to_work_id = ${targetWorkId} AND type = 'prerequisite' AND status = 'approved'
      UNION ALL
      SELECT e.from_work_id, p.depth + 1
      FROM work_edges e JOIN prereqs p ON e.to_work_id = p.work_id
      WHERE e.type = 'prerequisite' AND e.status = 'approved'
    )
    SELECT w.id::int AS id, w.slug, w.title, max(p.depth)::int AS depth
    FROM prereqs p JOIN works w ON w.id = p.work_id
    WHERE NOT EXISTS (
      SELECT 1 FROM reading_entries r
      WHERE r.user_id = ${userId} AND r.work_id = p.work_id AND r.status = 'read'
    )
    GROUP BY w.id, w.slug, w.title
    ORDER BY depth DESC, w.title
  `);
  return [...rows];
}

export type TrackProgressRow = {
  stage: number;
  slug: string;
  title: string;
  is_optional: boolean;
  status: "want" | "reading" | "read" | "abandoned" | null;
  page_count: number | null;
};

/** Itens de um trilho com o status de leitura do usuário (derivado de reading_entries). */
export async function trackProgress(db: Executor, userId: number, trackId: number): Promise<TrackProgressRow[]> {
  const rows = await db.execute<TrackProgressRow>(sql`
    SELECT ti.stage, w.slug, w.title, ti.is_optional, r.status, w.page_count
    FROM track_items ti
    JOIN works w ON w.id = ti.work_id
    LEFT JOIN reading_entries r ON r.work_id = ti.work_id AND r.user_id = ${userId}
    WHERE ti.track_id = ${trackId}
    ORDER BY ti.stage, ti.is_optional, w.title
  `);
  return [...rows];
}

export type TrackViolation = { before: string; after: string; before_stage: number; after_stage: number };

/**
 * Prerrequisitos aprovados (diretos ou indiretos) que o trilho coloca no mesmo
 * estágio ou depois do livro que depende deles. Lista vazia = trilho coerente.
 */
export async function trackViolations(db: Executor, trackId: number): Promise<TrackViolation[]> {
  const rows = await db.execute<TrackViolation>(sql`
    WITH RECURSIVE closure AS (
      SELECT from_work_id AS ancestor, to_work_id AS descendant
      FROM work_edges WHERE type = 'prerequisite' AND status = 'approved'
      UNION
      SELECT c.ancestor, e.to_work_id
      FROM closure c JOIN work_edges e ON e.from_work_id = c.descendant
      WHERE e.type = 'prerequisite' AND e.status = 'approved'
    )
    SELECT wa.title AS before, wd.title AS after, a.stage::int AS before_stage, d.stage::int AS after_stage
    FROM closure c
    JOIN track_items a ON a.work_id = c.ancestor   AND a.track_id = ${trackId}
    JOIN track_items d ON d.work_id = c.descendant AND d.track_id = ${trackId}
    JOIN works wa ON wa.id = c.ancestor
    JOIN works wd ON wd.id = c.descendant
    WHERE a.stage >= d.stage
  `);
  return [...rows];
}
