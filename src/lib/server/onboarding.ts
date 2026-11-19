/**
 * Questionário de entrada: respostas → trilhas recomendadas, com os motivos.
 *
 * A pontuação é uma conta simples e explicável, sem modelo: cada parcela gera
 * uma frase do "por que esta trilha". As respostas viajam na URL (o questionário
 * funciona sem login e sem JavaScript) e só vão para o banco quando a pessoa,
 * já logada, começa uma trilha.
 */
import { eq, inArray, sql } from "drizzle-orm";
import type { DB } from "./db/client.ts";
import { readingEntries, userPreferences, users, userTracks, works } from "./db/schema.ts";

export const GOALS = {
  entender: "Entender um assunto a fundo",
  historias: "Me envolver com boas histórias",
  classicos: "Conhecer os clássicos",
  brasileiros: "Ler mais autores brasileiros",
} as const;
export type Goal = keyof typeof GOALS;

export const LEVELS = {
  voltando: { label: "Estou começando ou voltando a ler", target: 1.5 },
  frequente: { label: "Leio com frequência", target: 2.5 },
  experiente: { label: "Já li bastante sobre os temas que escolhi", target: 3.5 },
} as const;
export type Level = keyof typeof LEVELS;

export const PACES = {
  60: "Uns 2 a 3 livros curtos por mês, ou 1 longo",
  120: "Cerca de 2 livros por mês",
  200: "3 livros ou mais por mês",
} as const;
export type Pace = 60 | 120 | 200;

export type Answers = {
  interests: string[];
  goal: Goal | null;
  level: Level | null;
  pace: Pace | null;
  /** Slugs de obras que a pessoa já leu. */
  read: string[];
};

const SLUG = /^[a-z0-9-]{1,120}$/;

export function parseAnswers(params: URLSearchParams): Answers {
  const list = (key: string) =>
    params
      .getAll(key)
      .flatMap((v) => v.split(","))
      .map((v) => v.trim())
      .filter((v) => SLUG.test(v));
  const goal = params.get("objetivo");
  const level = params.get("nivel");
  const pace = Number(params.get("ritmo"));
  return {
    interests: [...new Set(list("interesses"))].slice(0, 10),
    goal: goal && goal in GOALS ? (goal as Goal) : null,
    level: level && level in LEVELS ? (level as Level) : null,
    pace: pace in PACES ? (pace as Pace) : null,
    read: [...new Set(list("lidos"))].slice(0, 50),
  };
}

export function answersToParams(a: Answers): URLSearchParams {
  const p = new URLSearchParams();
  if (a.interests.length) p.set("interesses", a.interests.join(","));
  if (a.goal) p.set("objetivo", a.goal);
  if (a.level) p.set("nivel", a.level);
  if (a.pace) p.set("ritmo", String(a.pace));
  if (a.read.length) p.set("lidos", a.read.join(","));
  return p;
}

// ---------------------------------------------------------------------------
// Dados das trilhas candidatas
// ---------------------------------------------------------------------------

export type CandidateItem = {
  slug: string;
  title: string;
  coverUrl: string | null;
  stage: number;
  isOptional: boolean;
  isFiction: boolean | null;
  firstPublished: number | null;
  originalLang: string | null;
  pageCount: number | null;
  difficulty: number | null;
};

export type Candidate = {
  slug: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  /** Tema de primeiro nível (o pai do tema da trilha, ou ele mesmo). */
  root: { slug: string; name: string };
  items: CandidateItem[];
};

/** Trilhas que podem ser recomendadas. Rascunhos só com ONBOARDING_INCLUDE_DRAFTS=1 (desenvolvimento). */
export function includeDrafts(): boolean {
  return process.env.ONBOARDING_INCLUDE_DRAFTS === "1";
}

export async function loadCandidates(db: Pick<DB, "execute">, { drafts = includeDrafts() } = {}): Promise<Candidate[]> {
  const rows = await db.execute<Omit<Candidate, "items"> & { items: CandidateItem[] }>(sql`
    SELECT t.slug, t.title, t.description, t.is_public AS "isPublic",
      json_build_object('slug', coalesce(p.slug, th.slug), 'name', coalesce(p.name, th.name)) AS root,
      (SELECT json_agg(json_build_object(
          'slug', w.slug, 'title', w.title, 'stage', ti.stage, 'isOptional', ti.is_optional,
          'isFiction', w.is_fiction, 'firstPublished', w.first_published, 'originalLang', w.original_lang,
          'pageCount', w.page_count, 'difficulty', wt.difficulty,
          'coverUrl', (SELECT e.cover_url FROM editions e WHERE e.work_id = w.id AND e.cover_url IS NOT NULL
                       ORDER BY (e.lang = 'pt') DESC, e.published_year DESC NULLS LAST, e.id LIMIT 1))
        ORDER BY ti.stage, ti.is_optional, w.title)
       FROM track_items ti JOIN works w ON w.id = ti.work_id
       LEFT JOIN work_themes wt ON wt.work_id = w.id AND wt.theme_id = t.theme_id
       WHERE ti.track_id = t.id) AS items
    FROM tracks t
    JOIN themes th ON th.id = t.theme_id
    LEFT JOIN themes p ON p.id = th.parent_id
    WHERE t.is_public OR ${drafts}
    ORDER BY t.is_official DESC, t.title`);
  return rows.map((r) => ({ ...r, items: r.items ?? [] }));
}

/** Opções da pergunta de interesses: temas de primeiro nível que têm trilha. */
export function interestOptions(candidates: Candidate[]) {
  const map = new Map<string, { slug: string; name: string; examples: string[] }>();
  for (const c of candidates) {
    const o = map.get(c.root.slug) ?? { ...c.root, examples: [] };
    o.examples.push(c.title.split(":")[0]!);
    map.set(c.root.slug, o);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt"));
}

/** Livros das duas primeiras etapas das trilhas dos interesses escolhidos (ou de todas). */
export function readOptions(candidates: Candidate[], interests: string[], limit = 12) {
  const pool = interests.length ? candidates.filter((c) => interests.includes(c.root.slug)) : candidates;
  const seen = new Set<string>();
  const out: { slug: string; title: string; coverUrl: string | null }[] = [];
  for (let stage = 1; stage <= 2; stage++)
    for (const c of pool)
      for (const i of c.items)
        if (i.stage === stage && !i.isOptional && !seen.has(i.slug) && out.length < limit) {
          seen.add(i.slug);
          out.push({ slug: i.slug, title: i.title, coverUrl: i.coverUrl });
        }
  return out;
}

// ---------------------------------------------------------------------------
// Pontuação
// ---------------------------------------------------------------------------

/** Páginas assumidas para obra sem contagem, só para estimar semanas. */
const DEFAULT_PAGES = 250;
const CLASSIC_BEFORE = 1950;

export type Recommendation = {
  slug: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  covers: string[];
  score: number;
  reasons: string[];
  /** Primeira etapa com leitura obrigatória ainda não lida. */
  startStage: number;
  stages: number;
  weeks: number | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function recommend(candidates: Candidate[], a: Answers, limit = 3): Recommendation[] {
  const read = new Set(a.read);
  const scored = candidates
    .filter((c) => c.items.length > 0)
    .map((c) => {
      const required = c.items.filter((i) => !i.isOptional);
      const m = required.length || 1;
      const reasons: string[] = [];
      let score = 0;

      if (a.interests.length && a.interests.includes(c.root.slug)) {
        score += 3;
        reasons.push(`Você escolheu ${c.root.name.toLowerCase()}.`);
      }

      if (a.goal) {
        const count = (pred: (i: CandidateItem) => boolean) => required.filter(pred).length;
        const fit: Record<Goal, [number, string]> = {
          entender: [count((i) => i.isFiction === false), "são ensaios ou não ficção"],
          historias: [count((i) => i.isFiction === true), "são romances, contos ou poesia"],
          classicos: [count((i) => i.firstPublished != null && i.firstPublished < CLASSIC_BEFORE), `foram publicados antes de ${CLASSIC_BEFORE}`],
          brasileiros: [count((i) => i.originalLang === "pt"), "foram escritos em português"],
        };
        const [n, phrase] = fit[a.goal];
        score += 2 * (n / m);
        if (n / m >= 0.5) reasons.push(`${n} dos ${m} livros principais ${phrase}.`);
      }

      if (a.level) {
        const diffs = required.map((i) => i.difficulty).filter((d): d is number => d != null);
        const avg = diffs.length ? diffs.reduce((x, y) => x + y, 0) / diffs.length : 3;
        const fit = 1 - Math.min(Math.abs(avg - LEVELS[a.level].target) / 3, 1);
        score += 1.5 * fit;
        if (fit >= 0.75) {
          const firstEasy = required.filter((i) => i.stage === 1).every((i) => (i.difficulty ?? 3) <= 2);
          reasons.push(
            a.level === "voltando" && firstEasy
              ? "Começa por leituras introdutórias."
              : a.level === "experiente"
                ? "Chega a leituras exigentes nas últimas etapas."
                : "O nível dos livros combina com a sua experiência de leitura.",
          );
        }
      }

      const readRequired = required.filter((i) => read.has(i.slug));
      const ratio = readRequired.length / m;
      if (ratio >= 0.8) {
        // pesa mais que o interesse: trilha já percorrida não deve ser a primeira sugestão
        score -= 5;
        reasons.push("Você já leu quase tudo desta trilha.");
      } else if (readRequired.length) {
        score += 0.5;
      }

      const startStage = required.find((i) => !read.has(i.slug))?.stage ?? c.items.at(-1)!.stage;
      if (readRequired.length && ratio < 0.8) {
        const names = readRequired.slice(0, 2).map((i) => i.title).join(" e ");
        const others = readRequired.length > 2 ? " e outros" : "";
        reasons.push(
          startStage > 1
            ? `Você já leu ${names}${others}: começa na etapa ${startStage}.`
            : `Você já leu ${names}${others}.`,
        );
      }

      const pagesLeft = required.filter((i) => !read.has(i.slug)).reduce((n, i) => n + (i.pageCount ?? DEFAULT_PAGES), 0);
      const weeks = a.pace ? Math.max(1, Math.ceil(pagesLeft / a.pace)) : null;
      if (weeks && ratio < 0.8) reasons.push(`Cerca de ${plural(weeks, "semana", "semanas")} no seu ritmo.`);

      return {
        slug: c.slug,
        title: c.title,
        description: c.description,
        isPublic: c.isPublic,
        covers: c.items.map((i) => i.coverUrl).filter((u): u is string => !!u),
        score: Math.round(score * 100) / 100,
        reasons,
        startStage,
        stages: Math.max(...c.items.map((i) => i.stage)),
        weeks,
      };
    });
  return scored.sort((x, y) => y.score - x.score || x.title.localeCompare(y.title, "pt")).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Gravação (pessoa logada escolheu uma trilha)
// ---------------------------------------------------------------------------

export async function saveOnboarding(db: DB, userId: number, a: Answers, trackId: number) {
  await db.transaction(async (tx) => {
    await tx
      .insert(userPreferences)
      .values({ userId, interests: a.interests, goal: a.goal, level: a.level })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { interests: a.interests, goal: a.goal, level: a.level, updatedAt: new Date() },
      });
    if (a.pace) await tx.update(users).set({ pagesPerWeek: a.pace }).where(eq(users.id, userId));

    if (a.read.length) {
      const found = await tx.select({ id: works.id }).from(works).where(inArray(works.slug, a.read));
      // Não sobrescreve o que a pessoa já marcou na estante (ex.: "lendo").
      for (const w of found)
        await tx.insert(readingEntries).values({ userId, workId: w.id, status: "read" }).onConflictDoNothing();
    }

    await tx.insert(userTracks).values({ userId, trackId }).onConflictDoNothing();
  });
}

