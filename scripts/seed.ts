/**
 * Seed do tema "estoicismo". Idempotente: limpa tudo e recria.
 *
 * Contagens de páginas são aproximadas (variam por edição) e datas antigas
 * são estimativas da composição da obra. openlibrary_id fica vazio de
 * propósito, até existir a importação real.
 */
import { sql } from "drizzle-orm";
import { client, db } from "../src/lib/server/db/client.ts";
import * as s from "../src/lib/server/db/schema.ts";
import { hashPassword } from "../src/lib/server/auth/password.ts";

/** Senha das contas de teste. Só para desenvolvimento. */
export const SEED_PASSWORD = "senha-de-teste";

type WorkSeed = {
  slug: string;
  title: string;
  authors: string[];
  lang: string;
  year: number;
  pages: number;
  description: string;
  /** Dificuldade por tema (1..5). */
  themes: Record<string, number>;
};

const WORKS: WorkSeed[] = [
  {
    slug: "licoes-de-estoicismo",
    title: "Lições de Estoicismo",
    authors: ["John Sellars"],
    lang: "en",
    year: 2019,
    pages: 112,
    description: "Introdução curta à história e às ideias centrais do estoicismo: lógica, física e ética.",
    themes: { estoicismo: 1, filosofia: 1 },
  },
  {
    slug: "um-guia-para-a-boa-vida",
    title: "Um Guia para a Boa Vida",
    authors: ["William B. Irvine"],
    lang: "en",
    year: 2009,
    pages: 320,
    description: "Apresenta o estoicismo como filosofia de vida prática, com técnicas como a visualização negativa.",
    themes: { estoicismo: 1 },
  },
  {
    slug: "o-obstaculo-e-o-caminho",
    title: "O Obstáculo É o Caminho",
    authors: ["Ryan Holiday"],
    lang: "en",
    year: 2014,
    pages: 224,
    description: "Leitura popular e motivacional inspirada em Marco Aurélio, focada em lidar com adversidades.",
    themes: { estoicismo: 1 },
  },
  {
    slug: "diario-estoico",
    title: "Diário Estoico",
    authors: ["Ryan Holiday", "Stephen Hanselman"],
    lang: "en",
    year: 2016,
    pages: 416,
    description: "366 meditações curtas, uma por dia, com trechos de Sêneca, Epicteto e Marco Aurélio.",
    themes: { estoicismo: 1 },
  },
  {
    slug: "manual-de-epicteto",
    title: "Manual (Encheirídion)",
    authors: ["Epicteto"],
    lang: "grc",
    year: 125,
    pages: 64,
    description: "Resumo dos ensinamentos de Epicteto compilado por Arriano. Abre com a dicotomia do controle.",
    themes: { estoicismo: 2, filosofia: 2 },
  },
  {
    slug: "discursos-de-epicteto",
    title: "Discursos",
    authors: ["Epicteto"],
    lang: "grc",
    year: 108,
    pages: 480,
    description: "Aulas de Epicteto registradas por Arriano. Versão longa e argumentada do que o Manual resume.",
    themes: { estoicismo: 3 },
  },
  {
    slug: "sobre-a-brevidade-da-vida",
    title: "Sobre a Brevidade da Vida",
    authors: ["Sêneca"],
    lang: "la",
    year: 49,
    pages: 96,
    description: "Ensaio curto sobre o uso do tempo. Boa porta de entrada para o estilo de Sêneca.",
    themes: { estoicismo: 2 },
  },
  {
    slug: "sobre-a-ira",
    title: "Sobre a Ira",
    authors: ["Sêneca"],
    lang: "la",
    year: 45,
    pages: 128,
    description: "Tratado sobre a natureza da raiva e como contê-la.",
    themes: { estoicismo: 2 },
  },
  {
    slug: "cartas-a-lucilio",
    title: "Cartas a Lucílio",
    authors: ["Sêneca"],
    lang: "la",
    year: 65,
    pages: 640,
    description: "124 cartas de orientação moral. Obra mais extensa e pessoal de Sêneca.",
    themes: { estoicismo: 3 },
  },
  {
    slug: "meditacoes",
    title: "Meditações",
    authors: ["Marco Aurélio"],
    lang: "grc",
    year: 180,
    pages: 256,
    description: "Anotações pessoais do imperador, escritas para si mesmo, sem intenção de publicação.",
    themes: { estoicismo: 2, filosofia: 2 },
  },
  {
    slug: "como-pensar-como-um-imperador-romano",
    title: "Como Pensar como um Imperador Romano",
    authors: ["Donald Robertson"],
    lang: "en",
    year: 2019,
    pages: 304,
    description: "Biografia de Marco Aurélio cruzada com a terapia cognitivo-comportamental.",
    themes: { estoicismo: 2 },
  },
  {
    slug: "a-cidadela-interior",
    title: "A Cidadela Interior",
    authors: ["Pierre Hadot"],
    lang: "fr",
    year: 1992,
    pages: 352,
    description: "Estudo acadêmico das Meditações e da estrutura do pensamento de Marco Aurélio.",
    themes: { estoicismo: 5, filosofia: 4 },
  },
  {
    slug: "o-que-e-a-filosofia-antiga",
    title: "O que É a Filosofia Antiga?",
    authors: ["Pierre Hadot"],
    lang: "fr",
    year: 1995,
    pages: 432,
    description: "Defende a filosofia antiga como modo de vida e exercício espiritual, não só teoria.",
    themes: { estoicismo: 4, filosofia: 3, epicurismo: 4 },
  },
  {
    slug: "carta-sobre-a-felicidade",
    title: "Carta sobre a Felicidade (a Meneceu)",
    authors: ["Epicuro"],
    lang: "grc",
    year: -300,
    pages: 48,
    description: "Síntese da ética epicurista. Escola rival do estoicismo, muito citada por Sêneca.",
    // Mesmo texto, dificuldades diferentes conforme o tema.
    themes: { epicurismo: 1, estoicismo: 2 },
  },
];

type EdgeSeed = {
  from: string;
  to: string;
  type: (typeof s.edgeType.enumValues)[number];
  theme?: string;
  status: (typeof s.edgeStatus.enumValues)[number];
  source: (typeof s.edgeSource.enumValues)[number];
  proposedBy: string;
  rationale: string;
};

const EDGES: EdgeSeed[] = [
  // Prerrequisitos aprovados pela curadoria
  {
    from: "manual-de-epicteto",
    to: "discursos-de-epicteto",
    type: "prerequisite",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "O Manual é o resumo que Arriano fez dos Discursos. Ler o resumo antes dá o mapa.",
  },
  {
    from: "manual-de-epicteto",
    to: "meditacoes",
    type: "prerequisite",
    theme: "estoicismo",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Marco Aurélio foi leitor de Epicteto. A dicotomia do controle aparece pronta nas Meditações.",
  },
  {
    from: "sobre-a-brevidade-da-vida",
    to: "cartas-a-lucilio",
    type: "prerequisite",
    theme: "estoicismo",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Texto curto que apresenta a voz de Sêneca antes das 124 cartas.",
  },
  {
    from: "meditacoes",
    to: "a-cidadela-interior",
    type: "prerequisite",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Hadot faz uma leitura comentada das Meditações. Sem o original, o estudo perde o sentido.",
  },
  {
    from: "licoes-de-estoicismo",
    to: "a-cidadela-interior",
    type: "prerequisite",
    theme: "estoicismo",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Hadot pressupõe a divisão estoica entre lógica, física e ética, que Sellars resume.",
  },

  // Outras relações aprovadas
  {
    from: "meditacoes",
    to: "como-pensar-como-um-imperador-romano",
    type: "deepens",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Relê as Meditações à luz da terapia cognitivo-comportamental.",
  },
  {
    from: "cartas-a-lucilio",
    to: "sobre-a-ira",
    type: "deepens",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Tratado dedicado a uma paixão que as cartas mencionam de passagem.",
  },
  {
    from: "licoes-de-estoicismo",
    to: "o-que-e-a-filosofia-antiga",
    type: "deepens",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Coloca o estoicismo no contexto das outras escolas antigas.",
  },
  {
    from: "carta-sobre-a-felicidade",
    to: "cartas-a-lucilio",
    type: "counterpoint",
    theme: "estoicismo",
    status: "approved",
    source: "curator",
    proposedBy: "curadoria",
    rationale: "Sêneca cita Epicuro nas primeiras cartas. Ler o adversário ilumina o argumento.",
  },

  // Propostas pendentes: não devem afetar nenhuma consulta
  {
    from: "diario-estoico",
    to: "meditacoes",
    type: "prerequisite",
    status: "proposed",
    source: "llm",
    proposedBy: "curadoria",
    rationale: "Sugestão automática: o diário apresenta trechos curtos das Meditações.",
  },
  {
    from: "um-guia-para-a-boa-vida",
    to: "manual-de-epicteto",
    type: "prerequisite",
    theme: "estoicismo",
    status: "proposed",
    source: "community",
    proposedBy: "ana",
    rationale: "Irvine explica a dicotomia do controle com exemplos modernos antes do texto seco do Manual.",
  },
  {
    // Fecharia o ciclo Manual → Meditações → Cidadela → Manual. Usada no demo.
    from: "a-cidadela-interior",
    to: "manual-de-epicteto",
    type: "prerequisite",
    status: "proposed",
    source: "community",
    proposedBy: "bruno",
    rationale: "Entender o contexto acadêmico antes de ir às fontes.",
  },
];

type TrackItemSeed = { work: string; stage: number; optional?: boolean; note?: string };

const TRACK_ITEMS: TrackItemSeed[] = [
  { work: "licoes-de-estoicismo", stage: 1 },
  { work: "o-obstaculo-e-o-caminho", stage: 1, optional: true, note: "Versão leve e motivacional, para quem quer começar pelo prático." },
  { work: "diario-estoico", stage: 1, optional: true, note: "Uma página por dia. Pode acompanhar a trilha inteira." },
  { work: "manual-de-epicteto", stage: 2 },
  { work: "sobre-a-brevidade-da-vida", stage: 2 },
  { work: "meditacoes", stage: 3 },
  { work: "cartas-a-lucilio", stage: 3, note: "Dá pra intercalar com outras leituras, uma carta por dia." },
  { work: "carta-sobre-a-felicidade", stage: 3, optional: true, note: "Contraponto epicurista. Leia junto das primeiras cartas." },
  { work: "discursos-de-epicteto", stage: 4 },
  { work: "como-pensar-como-um-imperador-romano", stage: 4, optional: true },
  { work: "a-cidadela-interior", stage: 5 },
  { work: "o-que-e-a-filosofia-antiga", stage: 5, optional: true },
];

function must<T>(map: Map<string, T>, key: string): T {
  const v = map.get(key);
  if (v === undefined) throw new Error(`seed: referência desconhecida "${key}"`);
  return v;
}

async function main() {
  const seedHash = await hashPassword(SEED_PASSWORD);
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      TRUNCATE works, editions, authors, work_authors, themes, work_themes, users,
               reading_entries, work_edges, edge_votes, tracks, track_items, user_tracks, sessions
      RESTART IDENTITY CASCADE
    `);

    // Temas
    const [filosofia] = await tx
      .insert(s.themes)
      .values({ slug: "filosofia", name: "Filosofia" })
      .returning();
    const childThemes = await tx
      .insert(s.themes)
      .values([
        {
          slug: "estoicismo",
          name: "Estoicismo",
          description: "Escola helenística centrada na virtude e no que está sob nosso controle.",
          parentId: filosofia!.id,
        },
        {
          slug: "epicurismo",
          name: "Epicurismo",
          description: "Escola helenística centrada no prazer moderado e na ausência de perturbação.",
          parentId: filosofia!.id,
        },
      ])
      .returning();
    const themeId = new Map([filosofia!, ...childThemes].map((t) => [t.slug, t.id]));

    // Usuários
    const users = await tx
      .insert(s.users)
      .values([
        { username: "curadoria", displayName: "Curadoria Trilhas" },
        { username: "ana", displayName: "Ana", pagesPerWeek: 120, email: "ana@exemplo.com", passwordHash: seedHash },
        { username: "bruno", displayName: "Bruno", pagesPerWeek: 60, email: "bruno@exemplo.com", passwordHash: seedHash },
      ])
      .returning();
    const userId = new Map(users.map((u) => [u.username, u.id]));

    // Autores
    const authorNames = [...new Set(WORKS.flatMap((w) => w.authors))];
    const authors = await tx
      .insert(s.authors)
      .values(authorNames.map((name) => ({ name })))
      .returning();
    const authorId = new Map(authors.map((a) => [a.name, a.id]));

    // Obras
    const works = await tx
      .insert(s.works)
      .values(
        WORKS.map((w) => ({
          slug: w.slug,
          title: w.title,
          originalLang: w.lang,
          firstPublished: w.year,
          pageCount: w.pages,
          description: w.description,
          isFiction: false,
        })),
      )
      .returning();
    const workId = new Map(works.map((w) => [w.slug, w.id]));

    await tx.insert(s.workAuthors).values(
      WORKS.flatMap((w) =>
        w.authors.map((a) => ({ workId: must(workId, w.slug), authorId: must(authorId, a) })),
      ),
    );

    await tx.insert(s.workThemes).values(
      WORKS.flatMap((w) =>
        Object.entries(w.themes).map(([theme, difficulty]) => ({
          workId: must(workId, w.slug),
          themeId: must(themeId, theme),
          difficulty,
        })),
      ),
    );

    // Grafo
    const curadoria = must(userId, "curadoria");
    const edges = await tx
      .insert(s.workEdges)
      .values(
        EDGES.map((e) => ({
          fromWorkId: must(workId, e.from),
          toWorkId: must(workId, e.to),
          type: e.type,
          themeId: e.theme ? must(themeId, e.theme) : null,
          status: e.status,
          source: e.source,
          rationale: e.rationale,
          proposedBy: must(userId, e.proposedBy),
          reviewedBy: e.status === "approved" ? curadoria : null,
        })),
      )
      .returning();

    // Votos na proposta da Ana (Irvine antes do Manual)
    const irvineEdge = edges.find(
      (e) =>
        e.fromWorkId === must(workId, "um-guia-para-a-boa-vida") &&
        e.toWorkId === must(workId, "manual-de-epicteto"),
    )!;
    await tx.insert(s.edgeVotes).values([
      { edgeId: irvineEdge.id, userId: must(userId, "ana"), vote: 1 },
      { edgeId: irvineEdge.id, userId: must(userId, "bruno"), vote: 1 },
    ]);

    // Trilho oficial
    const [track] = await tx
      .insert(s.tracks)
      .values({
        slug: "estoicismo-do-zero",
        title: "Estoicismo do zero",
        description: "Das introduções modernas às fontes antigas e, no fim, aos estudos acadêmicos.",
        themeId: must(themeId, "estoicismo"),
        authorId: curadoria,
        isOfficial: true,
      })
      .returning();

    await tx.insert(s.trackItems).values(
      TRACK_ITEMS.map((i) => ({
        trackId: track!.id,
        workId: must(workId, i.work),
        stage: i.stage,
        isOptional: i.optional ?? false,
        note: i.note ?? null,
      })),
    );

    // Leituras da Ana: leu o Manual e o Holiday, está no meio das Meditações
    const ana = must(userId, "ana");
    await tx.insert(s.readingEntries).values([
      { userId: ana, workId: must(workId, "manual-de-epicteto"), status: "read", rating: 9, finishedAt: "2026-09-02" },
      { userId: ana, workId: must(workId, "o-obstaculo-e-o-caminho"), status: "read", rating: 6, finishedAt: "2026-08-10" },
      { userId: ana, workId: must(workId, "meditacoes"), status: "reading", startedAt: "2026-10-20" },
      { userId: ana, workId: must(workId, "a-cidadela-interior"), status: "want" },
    ]);
    await tx.insert(s.userTracks).values({ userId: ana, trackId: track!.id });

    console.log(
      `seed ok: ${works.length} obras, ${authors.length} autores, ${edges.length} arestas, ` +
        `${TRACK_ITEMS.length} itens no trilho "${track!.title}"`,
    );
  });
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
