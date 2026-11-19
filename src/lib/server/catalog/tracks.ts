/**
 * Carga de trilhas curadas (content/trilhas) e publicação.
 *
 * Carregar: para cada obra, procura edições no Google Books/Open Library e
 * importa; aplica os dados da curadoria (título, ano, idioma, descrição,
 * autores); grava temas, relações como propostas e a trilha como rascunho.
 * Publicar: aprova as relações propostas entre as obras da trilha (com
 * checagem de ciclo), confere a ordem das etapas e torna a trilha pública.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { TrackDef, WorkDef } from "../../../../content/types.ts";
import { validateTrack } from "../../../../content/types.ts";
import type { DB } from "../db/client.ts";
import { editions, themes, trackItems, tracks, users, workAuthors, workEdges, workThemes, works } from "../db/schema.ts";
import { authorsOverlap } from "../external/clean.ts";
import { baseTitleKey, searchExternal, type ExternalSearchOptions } from "../external/search.ts";
import { titleSimilarity } from "../external/text.ts";
import type { ExternalWorkGroup } from "../external/types.ts";
import { approveEdge, trackViolations } from "../queries/graph.ts";
import { importGroup, resolveAuthor, type Tx } from "./import.ts";

/** Título parecido a partir disto, com autor em comum, conta como a mesma obra. */
export const MATCH_SIMILARITY = 0.6;

export type WorkReport = {
  slug: string;
  title: string;
  outcome: "importada" | "ja-existia" | "sem-edicoes";
  editions: number;
  /** Grupo externo escolhido, para conferência. */
  matched: { title: string; authors: string[] } | null;
  warnings: string[];
};

export type TrackReport = { slug: string; works: WorkReport[]; edgesProposed: number; isPublic: boolean };

type LoadOptions = Pick<ExternalSearchOptions, "fetch" | "googleApiKey"> & {
  /** Pausa entre consultas externas, para não sobrecarregar as APIs. */
  delayMs?: number;
  onProgress?: (msg: string) => void;
};

const surname = (name: string) => name.split(/\s+/).at(-1) ?? name;

/** Melhor grupo externo para a obra: autor em comum e título parecido. Resumos ficam de fora. */
export function pickGroup(def: WorkDef, groups: ExternalWorkGroup[]): { group: ExternalWorkGroup; score: number } | null {
  const scored = groups
    .filter((g) => !g.derivative)
    .filter((g) => authorsOverlap(g.authors, def.authors) || g.editions.some((e) => authorsOverlap(e.authors, def.authors)))
    .map((g) => {
      const people = [...def.authors, ...g.authors];
      const score = titleSimilarity(baseTitleKey(g.title, people), baseTitleKey(def.title, people));
      const pt = g.editions.filter((e) => e.lang === "pt").length;
      return { group: g, score, pt };
    })
    .filter((s) => s.score >= MATCH_SIMILARITY)
    .sort((a, b) => b.score - a.score || b.pt - a.pt);
  return scored[0] ?? null;
}

async function ensureTheme(tx: Tx, def: TrackDef["theme"]): Promise<number> {
  let parentId: number | null = null;
  if (def.parent) {
    const [p] = await tx
      .insert(themes)
      .values({ slug: def.parent.slug, name: def.parent.name })
      .onConflictDoUpdate({ target: themes.slug, set: { name: def.parent.name } })
      .returning({ id: themes.id });
    parentId = p!.id;
  }
  const [t] = await tx
    .insert(themes)
    .values({ slug: def.slug, name: def.name, description: def.description ?? null, parentId })
    .onConflictDoUpdate({ target: themes.slug, set: { name: def.name, description: def.description ?? null, parentId } })
    .returning({ id: themes.id });
  return t!.id;
}

async function authorsOf(tx: Tx, workId: number): Promise<string[]> {
  const rows = await tx.execute<{ name: string }>(sql`
    SELECT a.name FROM work_authors wa JOIN authors a ON a.id = wa.author_id WHERE wa.work_id = ${workId}`);
  return rows.map((r) => r.name);
}

async function setAuthors(tx: Tx, workId: number, names: string[]) {
  await tx.delete(workAuthors).where(eq(workAuthors.workId, workId));
  for (const name of names) {
    const authorId = await resolveAuthor(tx, name);
    await tx.insert(workAuthors).values({ workId, authorId }).onConflictDoNothing();
  }
}

/** Obra já cadastrada com o mesmo título-base e autor em comum (ou o mesmo slug). */
async function findExisting(tx: Tx, def: WorkDef): Promise<{ id: number; slug: string } | null> {
  const [bySlug] = await tx.select({ id: works.id, slug: works.slug }).from(works).where(eq(works.slug, def.slug));
  if (bySlug && authorsOverlap(await authorsOf(tx, bySlug.id), def.authors)) return bySlug;
  const candidates = await tx.execute<{ id: number; slug: string; title: string }>(sql`
    SELECT id::int AS id, slug, title FROM works WHERE normalize_search(${def.title}) <% search_text`);
  for (const c of candidates) {
    const people = [...def.authors];
    if (baseTitleKey(c.title, people) !== baseTitleKey(def.title, people)) continue;
    if (authorsOverlap(await authorsOf(tx, c.id), def.authors)) return { id: c.id, slug: c.slug };
  }
  return null;
}

async function loadWork(db: DB, def: WorkDef, opts: LoadOptions): Promise<{ id: number; report: WorkReport }> {
  const warnings: string[] = [];
  const query = def.query ?? `${def.title} ${surname(def.authors[0] ?? "")}`;
  let { groups, warnings: w } = await searchExternal(query, { db, fetch: opts.fetch, googleApiKey: opts.googleApiKey, limit: 30 });
  if (w.length) {
    // falha de rede passageira: tenta mais uma vez
    await new Promise((r) => setTimeout(r, 2000));
    ({ groups, warnings: w } = await searchExternal(query, { db, fetch: opts.fetch, googleApiKey: opts.googleApiKey, limit: 30 }));
  }
  warnings.push(...w);
  const pick = pickGroup(def, groups);

  return db.transaction(async (tx) => {
    let id: number;
    let slug: string;
    let outcome: WorkReport["outcome"];
    let created = false;

    // Obra da trilha já carregada antes: as edições entram nela.
    const [bySlug] = await tx.select({ id: works.id }).from(works).where(eq(works.slug, def.slug));
    const pinned = bySlug && authorsOverlap(await authorsOf(tx, bySlug.id), def.authors) ? bySlug.id : undefined;

    if (pick) {
      const r = await importGroup(tx, pick.group, { targetWorkId: pinned });
      id = r.workId;
      slug = r.slug;
      created = r.created;
      outcome = r.created ? "importada" : "ja-existia";
      if (r.conflicts.length) warnings.push(`${r.conflicts.length} ISBN já pertencem a outras obras`);
      if (r.duplicateCandidates.length)
        warnings.push(`possível duplicata de: ${r.duplicateCandidates.map((c) => c.slug).join(", ")}`);
    } else {
      const existing = await findExisting(tx, def);
      if (existing) {
        ({ id, slug } = existing);
        outcome = "ja-existia";
      } else {
        const [row] = await tx.insert(works).values({ slug: def.slug, title: def.title }).returning({ id: works.id, slug: works.slug });
        ({ id, slug } = row!);
        created = true;
        outcome = "sem-edicoes";
      }
      warnings.push("nenhuma edição correspondente nas APIs");
    }

    // A curadoria manda em título, ano, idioma, descrição e tipo.
    await tx
      .update(works)
      .set({ title: def.title, firstPublished: def.year, originalLang: def.lang, description: def.description, isFiction: def.isFiction })
      .where(eq(works.id, id));

    if (created) {
      await setAuthors(tx, id, def.authors);
      if (slug !== def.slug) {
        const [taken] = await tx.select({ id: works.id }).from(works).where(eq(works.slug, def.slug));
        if (!taken) {
          await tx.update(works).set({ slug: def.slug }).where(eq(works.id, id));
          slug = def.slug;
        } else warnings.push(`slug "${def.slug}" ocupado, ficou "${slug}"`);
      }
    } else if (!authorsOverlap(await authorsOf(tx, id), def.authors)) {
      warnings.push(`casou com "${slug}", que tem outros autores: ${(await authorsOf(tx, id)).join(", ")}`);
    }

    for (const fix of def.editionFixes ?? []) {
      const set: { title?: string; lang?: string } = {};
      if (fix.title) set.title = fix.title;
      if (fix.lang) set.lang = fix.lang;
      const fixed = await tx.update(editions).set(set).where(and(eq(editions.workId, id), eq(editions.isbn13, fix.isbn13))).returning({ id: editions.id });
      if (!fixed.length) warnings.push(`correção para ISBN ${fix.isbn13}, que não está nesta obra`);
    }

    const [count] = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM editions WHERE work_id = ${id}`);
    return {
      id,
      report: {
        slug,
        title: def.title,
        outcome,
        editions: count?.n ?? 0,
        matched: pick ? { title: pick.group.title, authors: pick.group.authors } : null,
        warnings,
      },
    };
  });
}

export async function loadTrack(db: DB, def: TrackDef, opts: LoadOptions = {}): Promise<TrackReport> {
  const errors = validateTrack(def);
  if (errors.length) throw new Error(`trilha "${def.slug}" inválida:\n  ${errors.join("\n  ")}`);

  const [curadoria] = await db.select({ id: users.id }).from(users).where(eq(users.username, "curadoria"));
  if (!curadoria) throw new Error('usuário "curadoria" não existe (rode o seed)');

  // Obras: uma transação por obra, para uma falha não desfazer as outras.
  const ids = new Map<string, number>();
  const reports: WorkReport[] = [];
  for (const w of def.works) {
    opts.onProgress?.(`  ${w.title}`);
    const { id, report } = await loadWork(db, w, opts);
    ids.set(w.slug, id);
    reports.push(report);
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
  }

  return db.transaction(async (tx) => {
    const themeId = await ensureTheme(tx, def.theme);

    for (const w of def.works)
      await tx
        .insert(workThemes)
        .values({ workId: ids.get(w.slug)!, themeId, difficulty: w.difficulty })
        .onConflictDoUpdate({ target: [workThemes.workId, workThemes.themeId], set: { difficulty: w.difficulty } });

    let edgesProposed = 0;
    for (const e of def.edges) {
      const inserted = await tx
        .insert(workEdges)
        .values({
          fromWorkId: ids.get(e.from)!,
          toWorkId: ids.get(e.to)!,
          type: e.type,
          themeId,
          status: "proposed",
          source: "llm",
          rationale: e.rationale,
          proposedBy: curadoria.id,
        })
        .onConflictDoNothing()
        .returning({ id: workEdges.id });
      edgesProposed += inserted.length;
    }

    const [existing] = await tx.select().from(tracks).where(eq(tracks.slug, def.slug));
    let trackId: number;
    if (existing) {
      trackId = existing.id;
      await tx.update(tracks).set({ title: def.title, description: def.description, themeId }).where(eq(tracks.id, trackId));
      await tx.delete(trackItems).where(eq(trackItems.trackId, trackId));
    } else {
      const [t] = await tx
        .insert(tracks)
        .values({ slug: def.slug, title: def.title, description: def.description, themeId, authorId: curadoria.id, isOfficial: true, isPublic: false })
        .returning({ id: tracks.id });
      trackId = t!.id;
    }
    await tx.insert(trackItems).values(
      def.stages.flatMap((stage, i) =>
        stage.map((item) => ({
          trackId,
          workId: ids.get(item.work)!,
          stage: i + 1,
          isOptional: item.optional ?? false,
          note: item.note ?? null,
        })),
      ),
    );

    return { slug: def.slug, works: reports, edgesProposed, isPublic: existing?.isPublic ?? false };
  });
}

export class PublishError extends Error {}

/** Aprova as relações propostas entre as obras da trilha e torna a trilha pública. */
export async function publishTrack(db: DB, slug: string, reviewerId: number) {
  return db.transaction(async (tx) => {
    const [track] = await tx.select().from(tracks).where(eq(tracks.slug, slug));
    if (!track) throw new PublishError(`trilha "${slug}" não existe`);
    const workIds = (await tx.select({ id: trackItems.workId }).from(trackItems).where(eq(trackItems.trackId, track.id))).map((r) => r.id);

    const pending = await tx
      .select({ id: workEdges.id })
      .from(workEdges)
      .where(
        and(eq(workEdges.status, "proposed"), inArray(workEdges.fromWorkId, workIds), inArray(workEdges.toWorkId, workIds)),
      );
    for (const e of pending) await approveEdge(tx as unknown as DB, e.id, reviewerId);

    const violations = await trackViolations(tx, track.id);
    if (violations.length)
      throw new PublishError(
        `a ordem das etapas contradiz os prerrequisitos:\n  ${violations.map((v) => `"${v.before}" (etapa ${v.before_stage}) antes de "${v.after}" (etapa ${v.after_stage})`).join("\n  ")}`,
      );

    await tx.update(tracks).set({ isPublic: true }).where(eq(tracks.id, track.id));
    return { approved: pending.length };
  });
}

