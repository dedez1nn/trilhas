/** Roda as consultas centrais do grafo contra o seed. Não altera dados. */
import { and, eq } from "drizzle-orm";
import { client, db } from "../src/lib/server/db/client.ts";
import { tracks, users, workEdges, works } from "../src/lib/server/db/schema.ts";
import {
  approveEdge,
  createsCycle,
  CycleError,
  missingPrerequisites,
  trackProgress,
  trackViolations,
} from "../src/lib/server/queries/graph.ts";

async function idOf<T extends { id: number }>(rows: Promise<T[]>, label: string) {
  const [row] = await rows;
  if (!row) throw new Error(`não encontrado: ${label} (rodou o seed?)`);
  return row.id;
}
const work = (slug: string) => idOf(db.select().from(works).where(eq(works.slug, slug)), slug);
const user = (username: string) => idOf(db.select().from(users).where(eq(users.username, username)), username);

const title = (t: string) => console.log(`\n== ${t}`);

async function main() {
  const [ana, bruno, curadoria] = await Promise.all([user("ana"), user("bruno"), user("curadoria")]);
  const [cidadela, manual, guia] = await Promise.all([
    work("a-cidadela-interior"),
    work("manual-de-epicteto"),
    work("um-guia-para-a-boa-vida"),
  ]);
  const trackId = await idOf(db.select().from(tracks).where(eq(tracks.slug, "estoicismo-do-zero")), "trilho");

  for (const [name, uid] of [["Ana", ana], ["Bruno", bruno]] as const) {
    title(`${name} quer ler "A Cidadela Interior". O que falta antes?`);
    const missing = await missingPrerequisites(db, uid, cidadela);
    for (const m of missing) console.log(`  [nível ${m.depth}] ${m.title}`);
    if (missing.length === 0) console.log("  nada, pode ler já");
  }

  title("Checagem de ciclo antes de aprovar prerrequisitos");
  console.log(`  Cidadela → Manual cria ciclo? ${await createsCycle(db, cidadela, manual)}`);
  console.log(`  Guia para a Boa Vida → Manual cria ciclo? ${await createsCycle(db, guia, manual)}`);

  const [cycleEdge] = await db
    .select()
    .from(workEdges)
    .where(and(eq(workEdges.fromWorkId, cidadela), eq(workEdges.toWorkId, manual)));
  try {
    await approveEdge(db, cycleEdge!.id, curadoria);
    console.log("  ERRO: a aresta cíclica foi aprovada");
  } catch (err) {
    if (!(err instanceof CycleError)) throw err;
    console.log(`  approveEdge recusou: ${err.message}`);
  }

  title('Trilho "Estoicismo do zero" é coerente com o grafo?');
  const violations = await trackViolations(db, trackId);
  if (violations.length === 0) console.log("  sim, nenhum prerrequisito fora de ordem");
  for (const v of violations)
    console.log(`  "${v.before}" (estágio ${v.before_stage}) deveria vir antes de "${v.after}" (estágio ${v.after_stage})`);

  title('Progresso da Ana no trilho "Estoicismo do zero"');
  const items = await trackProgress(db, ana, trackId);
  const icon = { read: "✔", reading: "▶", want: "·", abandoned: "✘" } as const;
  let stage = 0;
  for (const i of items) {
    if (i.stage !== stage) console.log(`  estágio ${(stage = i.stage)}`);
    const mark = i.status ? icon[i.status] : " ";
    console.log(`    ${mark} ${i.title}${i.is_optional ? " (opcional)" : ""}`);
  }
  const [anaRow] = await db.select().from(users).where(eq(users.id, ana));
  const required = items.filter((i) => !i.is_optional);
  const remainingPages = required
    .filter((i) => i.status !== "read")
    .reduce((sum, i) => sum + (i.page_count ?? 0), 0);
  const done = required.filter((i) => i.status === "read").length;
  console.log(
    `  obrigatórios lidos: ${done}/${required.length}, faltam ~${remainingPages} páginas ` +
      `(~${Math.ceil(remainingPages / (anaRow!.pagesPerWeek ?? 50))} semanas no ritmo dela)`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
