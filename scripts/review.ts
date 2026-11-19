/**
 * Fila de revisão de possíveis duplicatas.
 *
 *   npm run review                              lista a fila
 *   npm run review -- --merge 3                 junta, mantendo a obra sugerida
 *   npm run review -- --merge 3 --keep meditacoes   junta, mantendo a obra indicada
 *   npm run review -- --merge 3 --dry-run       mostra o que aconteceria
 *   npm run review -- --dismiss 3               não é duplicata
 *
 * As ações ficam registradas no usuário "curadoria".
 */
import { eq } from "drizzle-orm";
import { confirmDuplicate, dismissDuplicate, listDuplicateQueue, MergeError, type MergeResult, type WorkStats } from "../src/lib/server/catalog/merge.ts";
import { client, db } from "../src/lib/server/db/client.ts";
import { users, works } from "../src/lib/server/db/schema.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dryRun = args.includes("--dry-run");

const describe = (w: WorkStats) =>
  `${w.title} (${w.slug}) · ${w.authors.join(", ") || "sem autor"} · ${w.editions} ed. · ${w.readers} leitores${w.curated ? " · curada" : ""}`;

function printMerge(r: MergeResult) {
  const s = r.summary;
  console.log(`${dryRun ? "[simulação] " : ""}${r.removedSlug} juntada em ${r.keptSlug}`);
  console.log(`  edições movidas: ${s.editionsMoved}`);
  console.log(`  leituras movidas: ${s.readingEntriesMoved} (+${s.readingConflictsResolved} conflitos resolvidos)`);
  console.log(`  arestas movidas: ${s.edgesMoved} (${s.edgesSelfLoopsRemoved} laços e ${s.edgesDuplicatesRemoved} duplicadas removidas)`);
  console.log(`  itens de trilho: ${s.trackItemsMoved} movidos, ${s.trackItemsCollapsed} colapsados`);
  if (s.themesMoved || s.authorsCopied) console.log(`  temas: ${s.themesMoved}, autores herdados: ${s.authorsCopied}`);
  if (s.fieldsFilled.length) console.log(`  campos completados: ${s.fieldsFilled.join(", ")}`);
  for (const t of r.trackViolations)
    for (const v of t.violations)
      console.log(`  atenção, trilho ${t.trackId}: "${v.before}" (estágio ${v.before_stage}) precisa vir antes de "${v.after}" (estágio ${v.after_stage})`);
}

class DryRun extends Error {}

try {
  const [curadoria] = await db.select().from(users).where(eq(users.username, "curadoria"));
  const reviewerId = curadoria?.id ?? null;

  if (opt("--dismiss")) {
    await dismissDuplicate(db, Number(opt("--dismiss")), reviewerId);
    console.log("descartada");
  } else if (opt("--merge")) {
    let keepId: number | undefined;
    const keepSlug = opt("--keep");
    if (keepSlug) {
      const [w] = await db.select().from(works).where(eq(works.slug, keepSlug));
      if (!w) throw new MergeError(`obra ${keepSlug} não existe`);
      keepId = w.id;
    }
    let result: MergeResult | undefined;
    try {
      await db.transaction(async (tx) => {
        result = await confirmDuplicate(tx, Number(opt("--merge")), { reviewerId, keepId });
        if (dryRun) throw new DryRun();
      });
    } catch (e) {
      if (!(e instanceof DryRun)) throw e;
    }
    printMerge(result!);
  } else {
    const queue = await listDuplicateQueue(db);
    if (queue.length === 0) console.log("fila vazia");
    for (const q of queue) {
      const keep = q.suggestedKeepId === q.work.id ? q.work : q.candidate;
      console.log(`#${q.id}  score ${q.score.toFixed(2)}  ${q.reason}`);
      console.log(`     ${describe(q.work)}`);
      console.log(`     ${describe(q.candidate)}`);
      console.log(`     sugestão: manter ${keep.slug}\n`);
    }
  }
} catch (e) {
  if (e instanceof MergeError) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
  } else throw e;
} finally {
  await client.end();
}
