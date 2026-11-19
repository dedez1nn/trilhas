import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const fk = (name: string) => bigint(name, { mode: "number" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

/** Obra abstrata ("Meditações"). Grafo, trilhos e avaliações sempre apontam pra obra. */
export const works = pgTable(
  "works",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    originalLang: text("original_lang"),
    /** Ano da primeira publicação. Negativo = a.C. */
    firstPublished: smallint("first_published"),
    description: text("description"),
    /** Referência pra calcular ritmo; a edição pode ter contagem própria. */
    pageCount: integer("page_count"),
    isFiction: boolean("is_fiction"),
    openlibraryId: text("openlibrary_id").unique(),
    /**
     * Texto normalizado (minúsculo, sem acento) com título, títulos das edições
     * e autores. Mantido por triggers no banco (migration 0003): não escreva direto.
     */
    searchText: text("search_text").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("works_search_text_trgm").using("gin", t.searchText.op("gin_trgm_ops"))],
);

export const editionSource = pgEnum("edition_source", ["manual", "google_books", "open_library"]);

/** Edição física: ISBN, idioma, tradução. */
export const editions = pgTable(
  "editions",
  {
    id: id(),
    workId: fk("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    isbn13: text("isbn13").unique(),
    /** ISO 639-1; "und" quando desconhecido. */
    lang: text("lang").notNull(),
    title: text("title"),
    subtitle: text("subtitle"),
    /** "Edição Bilíngue", "Ed. Bolso"... */
    editionNote: text("edition_note"),
    publisher: text("publisher"),
    publishedYear: smallint("published_year"),
    pageCount: integer("page_count"),
    coverUrl: text("cover_url"),
    source: editionSource("source").notNull().default("manual"),
    googleBooksId: text("google_books_id").unique(),
    openlibraryEditionId: text("openlibrary_edition_id").unique(),
    /**
     * A "obra" do Open Library a que esta edição pertence lá. Em edições
     * brasileiras costuma ser um fragmento, não a obra canônica, por isso
     * fica aqui e não em works.openlibrary_id.
     */
    openlibraryWorkId: text("openlibrary_work_id"),
    createdAt: createdAt(),
  },
  (t) => [index("editions_work").on(t.workId), index("editions_ol_work").on(t.openlibraryWorkId)],
);

export const authors = pgTable("authors", {
  id: id(),
  name: text("name").notNull(),
  openlibraryId: text("openlibrary_id").unique(),
});

export const workAuthors = pgTable(
  "work_authors",
  {
    workId: fk("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    authorId: fk("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.workId, t.authorId] })],
);

// ---------------------------------------------------------------------------
// Temas
// ---------------------------------------------------------------------------

export const themes = pgTable("themes", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  parentId: fk("parent_id").references((): AnyPgColumn => themes.id),
});

/**
 * Dificuldade é por tema, não por obra: "Meditações" é introdutório em
 * estoicismo, mas exige bagagem em história romana.
 */
export const workThemes = pgTable(
  "work_themes",
  {
    workId: fk("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    themeId: fk("theme_id").notNull().references(() => themes.id, { onDelete: "cascade" }),
    difficulty: smallint("difficulty").notNull(),
    relevance: smallint("relevance").notNull().default(3),
  },
  (t) => [
    primaryKey({ columns: [t.workId, t.themeId] }),
    check("work_themes_difficulty_range", sql`${t.difficulty} BETWEEN 1 AND 5`),
    check("work_themes_relevance_range", sql`${t.relevance} BETWEEN 1 AND 5`),
  ],
);

// ---------------------------------------------------------------------------
// Usuários e leitura
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  id: id(),
  username: text("username").notNull().unique(),
  displayName: text("display_name"),
  /** Sempre minúsculo (normalizado no cadastro). NULL para contas de sistema, como "curadoria". */
  email: text("email").unique(),
  /** scrypt; formato em src/lib/server/auth/password.ts. NULL = conta sem login por senha. */
  passwordHash: text("password_hash"),
  /** Declarado no onboarding ou calculado do histórico. */
  pagesPerWeek: integer("pages_per_week"),
  createdAt: createdAt(),
});

/**
 * Sessões de login. O id é o SHA-256 do token que fica no cookie: quem lê o
 * banco não consegue se passar por ninguém.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

export const readingStatus = pgEnum("reading_status", ["want", "reading", "read", "abandoned"]);

export const readingEntries = pgTable(
  "reading_entries",
  {
    id: id(),
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    workId: fk("work_id").notNull().references(() => works.id),
    editionId: fk("edition_id").references(() => editions.id),
    status: readingStatus("status").notNull(),
    /** 1..10, permite meia estrela na UI. */
    rating: smallint("rating"),
    startedAt: date("started_at"),
    finishedAt: date("finished_at"),
    review: text("review"),
    /** Ex: 'goodreads_csv'. */
    importedFrom: text("imported_from"),
  },
  (t) => [
    // Releituras ficam pra depois (exigiria tabela de sessões de leitura).
    unique("reading_entries_user_work").on(t.userId, t.workId),
    check("reading_entries_rating_range", sql`${t.rating} BETWEEN 1 AND 10`),
  ],
);

// ---------------------------------------------------------------------------
// Grafo
// ---------------------------------------------------------------------------

export const edgeType = pgEnum("edge_type", [
  /** Leia A antes de B. Único tipo que define ordem; precisa formar um DAG. */
  "prerequisite",
  /** B aprofunda A. */
  "deepens",
  /** B contrapõe ou discorda de A. */
  "counterpoint",
  /** Mesmo mundo ficcional, sem ordem obrigatória. */
  "same_universe",
  /** Próximo volume da série. */
  "series_next",
]);
export const edgeStatus = pgEnum("edge_status", ["proposed", "approved", "rejected"]);
export const edgeSource = pgEnum("edge_source", ["curator", "community", "series_metadata", "llm"]);

export const workEdges = pgTable(
  "work_edges",
  {
    id: id(),
    fromWorkId: fk("from_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    toWorkId: fk("to_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    type: edgeType("type").notNull(),
    /** NULL = a relação vale em qualquer contexto. */
    themeId: fk("theme_id").references(() => themes.id),
    status: edgeStatus("status").notNull().default("proposed"),
    source: edgeSource("source").notNull(),
    rationale: text("rationale"),
    proposedBy: fk("proposed_by").references(() => users.id),
    reviewedBy: fk("reviewed_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("work_edges_no_self_loop", sql`${t.fromWorkId} <> ${t.toWorkId}`),
    // NULLS NOT DISTINCT: sem isso, duas arestas iguais com theme_id NULL passariam.
    unique("work_edges_unique").on(t.fromWorkId, t.toWorkId, t.type, t.themeId).nullsNotDistinct(),
    index("work_edges_to_approved").on(t.toWorkId).where(sql`${t.status} = 'approved'`),
    index("work_edges_from_approved").on(t.fromWorkId).where(sql`${t.status} = 'approved'`),
  ],
);

export const edgeVotes = pgTable(
  "edge_votes",
  {
    edgeId: fk("edge_id").notNull().references(() => workEdges.id, { onDelete: "cascade" }),
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    vote: smallint("vote").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.edgeId, t.userId] }),
    check("edge_votes_value", sql`${t.vote} IN (-1, 1)`),
  ],
);

// ---------------------------------------------------------------------------
// Trilhos
// ---------------------------------------------------------------------------

export const tracks = pgTable("tracks", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  themeId: fk("theme_id").notNull().references(() => themes.id),
  authorId: fk("author_id").references(() => users.id),
  forkedFromId: fk("forked_from_id").references((): AnyPgColumn => tracks.id),
  isOfficial: boolean("is_official").notNull().default(false),
  isPublic: boolean("is_public").notNull().default(true),
  createdAt: createdAt(),
});

/**
 * `stage` permite leitura em paralelo: tudo no estágio 2 pode ser lido em
 * qualquer ordem, mas só depois do estágio 1.
 */
export const trackItems = pgTable(
  "track_items",
  {
    trackId: fk("track_id").notNull().references(() => tracks.id, { onDelete: "cascade" }),
    workId: fk("work_id").notNull().references(() => works.id),
    stage: smallint("stage").notNull(),
    isOptional: boolean("is_optional").notNull().default(false),
    note: text("note"),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.workId] })],
);

/** Progresso não fica aqui: é derivado de reading_entries. */
export const userTracks = pgTable(
  "user_tracks",
  {
    userId: fk("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    trackId: fk("track_id").notNull().references(() => tracks.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    targetEnd: date("target_end"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.trackId] })],
);

// ---------------------------------------------------------------------------
// Cache de APIs externas
// ---------------------------------------------------------------------------

/**
 * Respostas brutas das APIs (Google Books, Open Library). Guardar o bruto, e não
 * o normalizado, permite mudar a normalização sem gastar cota refazendo chamadas.
 * A chave nunca inclui a API key.
 */
export const externalCache = pgTable("external_cache", {
  key: text("key").primaryKey(),
  payload: jsonb("payload").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Duplicatas
// ---------------------------------------------------------------------------

export const duplicateStatus = pgEnum("duplicate_status", ["pending", "merged", "dismissed"]);

/**
 * Obras que talvez sejam a mesma ("Meditaciones" e "Meditações"). A importação
 * nunca junta por similaridade sozinha: registra aqui para revisão.
 */
export const workDuplicateCandidates = pgTable(
  "work_duplicate_candidates",
  {
    id: id(),
    workId: fk("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    candidateWorkId: fk("candidate_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
    score: real("score").notNull(),
    reason: text("reason").notNull(),
    status: duplicateStatus("status").notNull().default("pending"),
    reviewedBy: fk("reviewed_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("work_duplicate_candidates_pair").on(t.workId, t.candidateWorkId),
    check("work_duplicate_candidates_distinct", sql`${t.workId} <> ${t.candidateWorkId}`),
  ],
);

/**
 * Histórico de junções. A obra removida some (e com ela as linhas de
 * work_duplicate_candidates que apontavam para ela), então o registro fica aqui,
 * sem FK para a removida.
 */
export const workMerges = pgTable("work_merges", {
  id: id(),
  keptWorkId: fk("kept_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  removedWorkId: bigint("removed_work_id", { mode: "number" }).notNull(),
  removedSlug: text("removed_slug").notNull(),
  removedTitle: text("removed_title").notNull(),
  /** Contagens do que foi movido, descartado ou resolvido. */
  summary: jsonb("summary").notNull(),
  mergedBy: fk("merged_by").references(() => users.id),
  createdAt: createdAt(),
});

/** Slugs de obras removidas por junção, para links antigos continuarem funcionando. */
export const workSlugRedirects = pgTable("work_slug_redirects", {
  slug: text("slug").primaryKey(),
  workId: fk("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Preferências (questionário de entrada)
// ---------------------------------------------------------------------------

export const readingGoal = pgEnum("reading_goal", ["entender", "historias", "classicos", "brasileiros"]);
export const readingLevel = pgEnum("reading_level", ["voltando", "frequente", "experiente"]);

/** Respostas do questionário de entrada. O ritmo fica em users.pages_per_week. */
export const userPreferences = pgTable("user_preferences", {
  userId: fk("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Slugs dos temas de primeiro nível escolhidos. */
  interests: text("interests").array().notNull().default(sql`'{}'`),
  goal: readingGoal("goal"),
  level: readingLevel("level"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
