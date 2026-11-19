/** Consultas que alimentam as páginas (obra, estante, trilhos, início). */
import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { readingEntries, tracks, users, works } from "../db/schema.ts";

type Executor = Pick<DB, "execute" | "select">;

export type Status = (typeof readingEntries.$inferSelect)["status"];

export type WorkRef = { slug: string; title: string; authors: string[]; coverUrl: string | null };

export type Relation = WorkRef & { rationale: string | null };

export type WorkPage = {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  pageCount: number | null;
  firstPublished: number | null;
  authors: string[];
  themes: { slug: string; name: string; difficulty: number }[];
  editions: {
    isbn13: string | null;
    title: string | null;
    editionNote: string | null;
    publisher: string | null;
    publishedYear: number | null;
    pageCount: number | null;
    lang: string;
    coverUrl: string | null;
  }[];
  /** Prerrequisitos aprovados: ler antes. */
  before: Relation[];
  /** Obras que têm esta como prerrequisito: ler depois. */
  after: Relation[];
  /** Esta obra é aprofundada por... */
  deeper: Relation[];
  /** Esta obra aprofunda... */
  deepens: Relation[];
  counterpoints: Relation[];
  tracks: { slug: string; title: string; stage: number; stages: number; isOptional: boolean }[];
  entry: { status: Status; rating: number | null } | null;
};

const authorsOf = (alias: string) =>
  sql.raw(`coalesce((SELECT array_agg(a.name ORDER BY a.name) FROM work_authors wa
    JOIN authors a ON a.id = wa.author_id WHERE wa.work_id = ${alias}.id), '{}')`);

/** Capa da obra: edição em português com capa primeiro, a mais recente. */
const coverOf = (alias: string) =>
  sql.raw(`(SELECT e.cover_url FROM editions e WHERE e.work_id = ${alias}.id AND e.cover_url IS NOT NULL
    ORDER BY (e.lang = 'pt') DESC, e.published_year DESC NULLS LAST, e.id LIMIT 1)`);

export async function getWorkPage(db: Executor, workId: number, userId: number | null): Promise<WorkPage | null> {
  const [work] = await db.select().from(works).where(eq(works.id, workId));
  if (!work) return null;

  const [authorsRow] = await db.execute<{ authors: string[] }>(sql`SELECT ${authorsOf("w")} AS authors FROM works w WHERE w.id = ${workId}`);

  const themes = await db.execute<WorkPage["themes"][number]>(sql`
    SELECT t.slug, t.name, wt.difficulty FROM work_themes wt JOIN themes t ON t.id = wt.theme_id
    WHERE wt.work_id = ${workId} ORDER BY wt.relevance DESC, t.name`);

  const editions = await db.execute<WorkPage["editions"][number]>(sql`
    SELECT isbn13, title, edition_note AS "editionNote", publisher, published_year AS "publishedYear",
      page_count AS "pageCount", lang, cover_url AS "coverUrl"
    FROM editions WHERE work_id = ${workId}
    ORDER BY (lang = 'pt') DESC, (cover_url IS NOT NULL) DESC, published_year DESC NULLS LAST, id`);

  const edges = await db.execute<{ dir: "in" | "out"; type: string; slug: string; title: string; authors: string[]; coverUrl: string | null; rationale: string | null }>(sql`
    SELECT 'out' AS dir, e.type, o.slug, o.title, ${authorsOf("o")} AS authors, ${coverOf("o")} AS "coverUrl", e.rationale
    FROM work_edges e JOIN works o ON o.id = e.to_work_id
    WHERE e.from_work_id = ${workId} AND e.status = 'approved'
    UNION ALL
    SELECT 'in', e.type, o.slug, o.title, ${authorsOf("o")}, ${coverOf("o")}, e.rationale
    FROM work_edges e JOIN works o ON o.id = e.from_work_id
    WHERE e.to_work_id = ${workId} AND e.status = 'approved'
    ORDER BY title`);
  const pick = (dir: "in" | "out", type: string) =>
    edges.filter((e) => e.dir === dir && e.type === type).map(({ slug, title, authors, coverUrl, rationale }) => ({ slug, title, authors, coverUrl, rationale }));

  const trackRows = await db.execute<WorkPage["tracks"][number]>(sql`
    SELECT t.slug, t.title, ti.stage, ti.is_optional AS "isOptional",
      (SELECT max(stage) FROM track_items x WHERE x.track_id = t.id)::int AS stages
    FROM track_items ti JOIN tracks t ON t.id = ti.track_id
    WHERE ti.work_id = ${workId} AND t.is_public ORDER BY t.is_official DESC, t.title`);

  let entry: WorkPage["entry"] = null;
  if (userId) {
    const [e] = await db
      .select({ status: readingEntries.status, rating: readingEntries.rating })
      .from(readingEntries)
      .where(and(eq(readingEntries.userId, userId), eq(readingEntries.workId, workId)));
    entry = e ?? null;
  }

  return {
    id: work.id,
    slug: work.slug,
    title: work.title,
    description: work.description,
    pageCount: work.pageCount,
    firstPublished: work.firstPublished,
    authors: authorsRow?.authors ?? [],
    themes: [...themes],
    editions: [...editions],
    before: pick("in", "prerequisite"),
    after: pick("out", "prerequisite"),
    deeper: pick("out", "deepens"),
    deepens: pick("in", "deepens"),
    counterpoints: [...pick("out", "counterpoint"), ...pick("in", "counterpoint")],
    tracks: [...trackRows],
    entry,
  };
}

export type ShelfEntry = WorkRef & {
  status: Status;
  rating: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  pageCount: number | null;
};

export async function getShelf(db: Executor, userId: number): Promise<ShelfEntry[]> {
  const rows = await db.execute<ShelfEntry>(sql`
    SELECT w.slug, w.title, ${authorsOf("w")} AS authors, ${coverOf("w")} AS "coverUrl", r.status, r.rating,
      r.started_at::text AS "startedAt", r.finished_at::text AS "finishedAt", w.page_count AS "pageCount"
    FROM reading_entries r JOIN works w ON w.id = r.work_id
    WHERE r.user_id = ${userId}
    ORDER BY coalesce(r.finished_at, r.started_at) DESC NULLS LAST, w.title`);
  return [...rows];
}

export type TrackSummary = { slug: string; title: string; description: string | null; theme: string; stages: number; works: number; isOfficial: boolean; covers: string[] };

export async function listTracks(db: Executor): Promise<TrackSummary[]> {
  const rows = await db.execute<TrackSummary>(sql`
    SELECT t.slug, t.title, t.description, th.name AS theme, t.is_official AS "isOfficial",
      (SELECT max(stage) FROM track_items x WHERE x.track_id = t.id)::int AS stages,
      (SELECT count(*) FROM track_items x WHERE x.track_id = t.id)::int AS works,
      coalesce((SELECT array_agg(c.cover ORDER BY c.stage, c.is_optional) FROM (
        SELECT ${coverOf("w")} AS cover, x.stage, x.is_optional
        FROM track_items x JOIN works w ON w.id = x.work_id WHERE x.track_id = t.id
      ) c WHERE c.cover IS NOT NULL), '{}') AS covers
    FROM tracks t JOIN themes th ON th.id = t.theme_id
    WHERE t.is_public ORDER BY t.is_official DESC, t.title`);
  return [...rows];
}

export type TrackPage = {
  slug: string;
  isDraft: boolean;
  /** Relações propostas entre obras da trilha, para a revisão do rascunho. */
  proposed: { from: string; to: string; type: string; rationale: string | null }[];
  title: string;
  description: string | null;
  theme: string;
  author: string | null;
  pagesPerWeek: number | null;
  following: boolean;
  stages: {
    stage: number;
    items: (WorkRef & { isOptional: boolean; note: string | null; pageCount: number | null; status: Status | null })[];
  }[];
};

export async function getTrackPage(db: Executor, slug: string, userId: number | null): Promise<TrackPage | null> {
  const [track] = await db
    .select({ id: tracks.id, slug: tracks.slug, title: tracks.title, description: tracks.description, themeId: tracks.themeId, authorId: tracks.authorId, isPublic: tracks.isPublic })
    .from(tracks)
    .where(eq(tracks.slug, slug));
  // Rascunhos abrem pelo link direto (para revisão), mas não aparecem nas listagens.
  if (!track) return null;

  const [meta] = await db.execute<{ theme: string; author: string | null }>(sql`
    SELECT th.name AS theme, coalesce(u.display_name, u.username) AS author
    FROM themes th LEFT JOIN users u ON u.id = ${track.authorId} WHERE th.id = ${track.themeId}`);

  const items = await db.execute<TrackPage["stages"][number]["items"][number] & { stage: number }>(sql`
    SELECT ti.stage, w.slug, w.title, ${authorsOf("w")} AS authors, ${coverOf("w")} AS "coverUrl", ti.is_optional AS "isOptional", ti.note,
      w.page_count AS "pageCount", r.status
    FROM track_items ti JOIN works w ON w.id = ti.work_id
    LEFT JOIN reading_entries r ON r.work_id = w.id AND r.user_id = ${userId ?? 0}
    WHERE ti.track_id = ${track.id}
    ORDER BY ti.stage, ti.is_optional, w.title`);

  const stages: TrackPage["stages"] = [];
  for (const { stage, ...item } of items) {
    let s = stages.find((x) => x.stage === stage);
    if (!s) stages.push((s = { stage, items: [] }));
    s.items.push(item);
  }

  let pagesPerWeek: number | null = null;
  let following = false;
  if (userId) {
    const [u] = await db.select({ ppw: users.pagesPerWeek }).from(users).where(eq(users.id, userId));
    pagesPerWeek = u?.ppw ?? null;
    const [f] = await db.execute(sql`SELECT 1 FROM user_tracks WHERE user_id = ${userId} AND track_id = ${track.id}`);
    following = !!f;
  }

  const proposed = track.isPublic
    ? []
    : await db.execute<TrackPage["proposed"][number]>(sql`
        SELECT f.title AS "from", t.title AS "to", e.type, e.rationale
        FROM work_edges e JOIN works f ON f.id = e.from_work_id JOIN works t ON t.id = e.to_work_id
        WHERE e.status = 'proposed'
          AND e.from_work_id IN (SELECT work_id FROM track_items WHERE track_id = ${track.id})
          AND e.to_work_id IN (SELECT work_id FROM track_items WHERE track_id = ${track.id})
        ORDER BY e.type, f.title`);

  return {
    slug: track.slug,
    isDraft: !track.isPublic,
    proposed: [...proposed],
    title: track.title,
    description: track.description,
    theme: meta?.theme ?? "",
    author: meta?.author ?? null,
    pagesPerWeek,
    following,
    stages,
  };
}

/** Leituras em andamento, para a página inicial. */
export async function currentlyReading(db: Executor, userId: number): Promise<WorkRef[]> {
  const rows = await db.execute<WorkRef>(sql`
    SELECT w.slug, w.title, ${authorsOf("w")} AS authors, ${coverOf("w")} AS "coverUrl"
    FROM reading_entries r JOIN works w ON w.id = r.work_id
    WHERE r.user_id = ${userId} AND r.status = 'reading'
    ORDER BY r.started_at DESC NULLS LAST`);
  return [...rows];
}


export const STATUSES = ["want", "reading", "read", "abandoned"] as const satisfies readonly Status[];

/**
 * Grava o status de leitura. Datas são preenchidas na primeira vez que o
 * status aparece (começou a ler, terminou) e não são sobrescritas depois.
 * `rating` em 1..10 (meia estrela na interface) ou null.
 */
export async function setReading(
  db: Pick<DB, "insert">,
  userId: number,
  workId: number,
  status: Status,
  rating: number | null,
) {
  const today = new Date().toISOString().slice(0, 10);
  await db
    .insert(readingEntries)
    .values({
      userId,
      workId,
      status,
      rating,
      startedAt: status === "reading" || status === "read" ? today : null,
      finishedAt: status === "read" ? today : null,
    })
    .onConflictDoUpdate({
      target: [readingEntries.userId, readingEntries.workId],
      set: {
        status,
        rating,
        startedAt: sql`coalesce(${readingEntries.startedAt}, ${status === "reading" || status === "read" ? today : null}::date)`,
        finishedAt: sql`coalesce(${readingEntries.finishedAt}, ${status === "read" ? today : null}::date)`,
      },
    });
}

export async function removeReading(db: Pick<DB, "delete">, userId: number, workId: number) {
  await db.delete(readingEntries).where(and(eq(readingEntries.userId, userId), eq(readingEntries.workId, workId)));
}
