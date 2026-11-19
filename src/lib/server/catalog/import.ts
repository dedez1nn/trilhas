/**
 * Importação sob demanda: grava no banco um grupo de edições vindo da busca
 * externa, decidindo se ele é uma obra que já existe ou uma obra nova.
 *
 * Ordem de decisão (a primeira que casar vence):
 *   1. algum ISBN do grupo já está cadastrado         → mesma obra
 *   2. alguma edição já cadastrada tem a mesma "obra" do Open Library → mesma obra
 *   3. título-base idêntico e autor em comum           → mesma obra
 *   4. nada disso                                      → obra nova; obras com título
 *      parecido e autor em comum viram candidatas a duplicata, para revisão.
 *
 * Similaridade sozinha nunca junta obras.
 */
import { eq, inArray, sql } from "drizzle-orm";
import type { DB } from "../db/client.ts";
import { authors, editions, workAuthors, workDuplicateCandidates, works } from "../db/schema.ts";
import { authorsOverlap, sameAuthor } from "../external/clean.ts";
import { baseTitleKey, isDerivative } from "../external/search.ts";
import { normalize, titleSimilarity, tokens } from "../external/text.ts";
import type { ExternalEdition, ExternalWorkGroup } from "../external/types.ts";

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** O db ou uma transação já aberta (nesse caso a importação vira um savepoint). */
export type Conn = DB | Tx;

export type MatchKind = "isbn" | "openlibrary_work" | "title_author" | "new" | "target";

export type ImportResult = {
  workId: number;
  slug: string;
  created: boolean;
  match: { kind: MatchKind; detail: string };
  /** ISBNs gravados agora. */
  editionsAdded: string[];
  /** ISBNs que já estavam nesta obra. */
  editionsSkipped: string[];
  /** ISBNs que já pertencem a outra obra: não são movidos. */
  conflicts: { isbn13: string; workId: number; slug: string }[];
  duplicateCandidates: { workId: number; slug: string; title: string; score: number }[];
};

/** Título parecido a partir disto, com autor em comum, vira candidata a duplicata. */
export const DUPLICATE_SIMILARITY = 0.5;
/** Só as mais parecidas: "Manual" de Epicteto tem dezenas de edições com títulos próximos. */
export const MAX_DUPLICATE_CANDIDATES = 3;

type WorkRow = { id: number; slug: string; title: string; authors: string[] };

/**
 * `targetWorkId`: a curadoria já sabe qual é a obra; as edições entram nela sem
 * passar pelas regras de casamento (ISBN de outra obra continua sendo conflito).
 */
export async function importGroup(
  conn: Conn,
  group: ExternalWorkGroup,
  { targetWorkId }: { targetWorkId?: number } = {},
): Promise<ImportResult> {
  return (conn as DB).transaction(async (tx) => {
    // Serializa importações: dois usuários escolhendo o mesmo livro ao mesmo
    // tempo criariam a obra duas vezes. Importar é raro, o custo é baixo.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('catalog_import'))`);

    const isbns = group.editions.map((e) => e.isbn13);
    const known = isbns.length
      ? (
          await tx
            .select({ isbn13: editions.isbn13, workId: editions.workId, slug: works.slug })
            .from(editions)
            .innerJoin(works, eq(works.id, editions.workId))
            .where(inArray(editions.isbn13, isbns))
        ).map((k) => ({ isbn13: k.isbn13!, work_id: k.workId, slug: k.slug }))
      : [];

    let target: { id: number; slug: string } | null = null;
    let match: ImportResult["match"];
    let candidates: ImportResult["duplicateCandidates"] = [];

    // Um ISBN cadastrado na obra errada não pode arrastar o grupo inteiro:
    // a obra achada pelo ISBN só vale se for compatível com o grupo.
    const forced = targetWorkId
      ? (await tx.select({ id: works.id, slug: works.slug }).from(works).where(eq(works.id, targetWorkId)))[0]
      : undefined;
    if (targetWorkId && !forced) throw new Error(`obra ${targetWorkId} não existe`);
    const byIsbn = forced ? null : await firstCompatible(tx, group, byFrequency(known.map((k) => k.work_id)));
    if (forced) {
      target = forced;
      match = { kind: "target", detail: "obra indicada pela curadoria" };
    } else if (byIsbn) {
      target = { id: byIsbn.id, slug: byIsbn.slug };
      match = { kind: "isbn", detail: `${known.filter((k) => k.work_id === byIsbn.id).length} de ${isbns.length} ISBNs já cadastrados` };
    } else {
      const olWorks = [...new Set(group.editions.map((e) => e.refs.openLibraryWork).filter((x): x is string => !!x))];
      const olRows = olWorks.length
        ? await tx
            .select({ workId: editions.workId, ol: editions.openlibraryWorkId })
            .from(editions)
            .where(inArray(editions.openlibraryWorkId, olWorks))
        : [];
      const byOl = await firstCompatible(tx, group, byFrequency(olRows.map((r) => r.workId)));
      if (byOl) {
        const ol = olRows.find((r) => r.workId === byOl.id)!.ol;
        target = { id: byOl.id, slug: byOl.slug };
        match = { kind: "openlibrary_work", detail: `edição já cadastrada da obra ${ol} do Open Library` };
      } else {
        const similar = await findSimilarWorks(tx, group);
        const exact = similar.find((s) => s.exact);
        if (exact) {
          target = { id: exact.work.id, slug: exact.work.slug };
          match = { kind: "title_author", detail: `mesmo título-base e autor de "${exact.work.title}"` };
        } else {
          match = { kind: "new", detail: "nenhuma obra correspondente" };
          candidates = similar
            .filter((s) => s.score >= DUPLICATE_SIMILARITY)
            .slice(0, MAX_DUPLICATE_CANDIDATES)
            .map((s) => ({ workId: s.work.id, slug: s.work.slug, title: s.work.title, score: s.score }));
        }
      }
    }

    let created = false;
    if (!target) {
      target = await createWork(tx, group);
      created = true;
      if (candidates.length)
        await tx
          .insert(workDuplicateCandidates)
          .values(
            candidates.map((c) => ({
              workId: target!.id,
              candidateWorkId: c.workId,
              score: c.score,
              reason: `título parecido (${c.score.toFixed(2)}) e autor em comum`,
            })),
          )
          .onConflictDoNothing();
    }

    const editionsAdded: string[] = [];
    const editionsSkipped: string[] = [];
    const conflicts: ImportResult["conflicts"] = [];
    for (const e of group.editions) {
      // Resumo agrupado com edições reais (título parecido) não vira edição da obra.
      if (!group.derivative && isDerivative(e)) {
        editionsSkipped.push(e.isbn13);
        continue;
      }
      const k = known.find((x) => x.isbn13 === e.isbn13);
      if (k && k.work_id === target.id) editionsSkipped.push(e.isbn13);
      else if (k) conflicts.push({ isbn13: e.isbn13, workId: k.work_id, slug: k.slug });
      else {
        const inserted = await tx.insert(editions).values(editionRow(target.id, e)).onConflictDoNothing().returning({ id: editions.id });
        // Conflito no id do Google/Open Library com ISBN diferente: raro, só pula.
        (inserted.length ? editionsAdded : editionsSkipped).push(e.isbn13);
      }
    }

    return {
      workId: target.id,
      slug: target.slug,
      created,
      match,
      editionsAdded,
      editionsSkipped,
      conflicts,
      duplicateCandidates: candidates,
    };
  });
}

function editionRow(workId: number, e: ExternalEdition): typeof editions.$inferInsert {
  return {
    workId,
    isbn13: e.isbn13,
    lang: e.lang ?? "und",
    title: e.title,
    subtitle: e.subtitle,
    editionNote: e.editionNote,
    publisher: e.publisher,
    publishedYear: e.year,
    pageCount: e.pageCount,
    coverUrl: e.coverUrl,
    source: e.refs.googleBooks ? "google_books" : "open_library",
    googleBooksId: e.refs.googleBooks ?? null,
    openlibraryEditionId: e.refs.openLibraryEdition ?? null,
    openlibraryWorkId: e.refs.openLibraryWork ?? null,
  };
}

/**
 * Obras com título parecido ou autor em comum. `exact` = título-base igual e
 * autor em comum. Só obras com autor em comum entram na lista.
 */
async function findSimilarWorks(tx: Tx, group: ExternalWorkGroup) {
  const authorTokens = [...new Set(group.authors.flatMap(tokens).filter((t) => t.length >= 4))];
  // Tokens vão como uma string só: o Drizzle expandiria um array JS em vários parâmetros.
  const rows = await tx.execute<WorkRow>(sql`
    WITH hits AS (
      SELECT w.id FROM works w
      WHERE normalize_search(${group.title}) <% w.search_text
      UNION
      SELECT wa.work_id FROM work_authors wa JOIN authors a ON a.id = wa.author_id
      WHERE regexp_split_to_array(normalize_search(a.name), '\\s+')
            && string_to_array(${authorTokens.join(" ")}, ' ')
    )
    SELECT w.id::int AS id, w.slug, w.title,
      coalesce(array_agg(a.name ORDER BY a.name) FILTER (WHERE a.name IS NOT NULL), '{}') AS authors
    FROM hits h
    JOIN works w ON w.id = h.id
    LEFT JOIN work_authors wa ON wa.work_id = w.id
    LEFT JOIN authors a ON a.id = wa.author_id
    GROUP BY w.id
  `);

  return rows
    .filter((w) => group.authors.length > 0 && authorsOverlap(w.authors, group.authors))
    .map((w) => {
      const people = [...w.authors, ...group.authors];
      const a = baseTitleKey(group.title, people);
      const b = baseTitleKey(w.title, people);
      return { work: w, exact: a === b, score: Math.round(titleSimilarity(a, b) * 100) / 100 };
    })
    .sort((x, y) => y.score - x.score);
}

async function createWork(tx: Tx, group: ExternalWorkGroup): Promise<{ id: number; slug: string }> {
  const slug = await uniqueSlug(tx, group.title);
  const [work] = await tx
    .insert(works)
    .values({
      slug,
      title: group.title,
      description: group.primary.description,
      pageCount: group.primary.pageCount,
      // Ano da obra e idioma original não vêm das APIs de forma confiável.
    })
    .returning({ id: works.id, slug: works.slug });

  const authorIds: number[] = [];
  for (const name of group.authors) authorIds.push(await resolveAuthor(tx, name));
  if (authorIds.length)
    await tx
      .insert(workAuthors)
      .values([...new Set(authorIds)].map((authorId) => ({ workId: work!.id, authorId })))
      .onConflictDoNothing();
  return work!;
}

/**
 * Reaproveita autor com o mesmo nome (sem acento/caixa) ou as mesmas palavras
 * em outra ordem ("Aurélio Marco"). Nome parcial ("Sêneca" e "Lucius Annaeus
 * Seneca") não reaproveita aqui: sem uma obra em comum, não dá para saber se é
 * a mesma pessoa.
 */
export async function resolveAuthor(tx: Tx, name: string): Promise<number> {
  const candidates = await tx.execute<{ id: number; name: string }>(sql`
    SELECT id::int AS id, name FROM authors WHERE normalize_search(name) % normalize_search(${name})
  `);
  const same = candidates.find((c) => normalize(c.name) === normalize(name) || sameAuthor(c.name, name));
  if (same) return same.id;
  const [created] = await tx.insert(authors).values({ name }).returning({ id: authors.id });
  return created!.id;
}

export function slugify(title: string): string {
  return (
    normalize(title)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/, "") || "obra"
  );
}

async function uniqueSlug(tx: Tx, title: string): Promise<string> {
  const base = slugify(title);
  const taken = await tx.execute<{ slug: string }>(sql`
    SELECT slug FROM works WHERE slug = ${base} OR slug LIKE ${`${base}-%`}
  `);
  const set = new Set(taken.map((t) => t.slug));
  if (!set.has(base)) return base;
  for (let n = 2; ; n++) if (!set.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Valores distintos, do mais frequente para o menos. */
function byFrequency<T>(items: T[]): T[] {
  const counts = new Map<T, number>();
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

/**
 * Primeira obra da lista compatível com o grupo: autor em comum ou, quando um
 * dos lados não tem autor, título parecido.
 */
async function firstCompatible(tx: Tx, group: ExternalWorkGroup, workIds: number[]): Promise<WorkRow | null> {
  if (workIds.length === 0) return null;
  const rows = await tx.execute<WorkRow>(sql`
    SELECT w.id::int AS id, w.slug, w.title,
      coalesce(array_agg(a.name ORDER BY a.name) FILTER (WHERE a.name IS NOT NULL), '{}') AS authors
    FROM works w
    LEFT JOIN work_authors wa ON wa.work_id = w.id
    LEFT JOIN authors a ON a.id = wa.author_id
    WHERE w.id IN (SELECT unnest(string_to_array(${workIds.join(",")}, ','))::bigint)
    GROUP BY w.id
  `);
  for (const id of workIds) {
    const w = rows.find((r) => r.id === id);
    if (!w) continue;
    if (w.authors.length && group.authors.length) {
      if (authorsOverlap(w.authors, group.authors)) return w;
    } else {
      const people = [...w.authors, ...group.authors];
      if (titleSimilarity(baseTitleKey(group.title, people), baseTitleKey(w.title, people)) >= DUPLICATE_SIMILARITY) return w;
    }
  }
  return null;
}
