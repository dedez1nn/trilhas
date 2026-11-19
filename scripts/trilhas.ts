/**
 * Trilhas curadas (content/trilhas).
 *
 *   npm run trilhas -- listar                   o que existe em content/ e no banco
 *   npm run trilhas -- carregar [slug ...]      carrega (ou recarrega) como rascunho; sem slug, todas
 *   npm run trilhas -- revisar <slug>           mostra etapas, edições e relações para revisão
 *   npm run trilhas -- publicar <slug>          aprova as relações e publica
 */
import { eq, sql } from "drizzle-orm";
import { TRACKS } from "../content/trilhas/index.ts";
import { validateTrack } from "../content/types.ts";
import { loadTrack, publishTrack, PublishError } from "../src/lib/server/catalog/tracks.ts";
import { client, db } from "../src/lib/server/db/client.ts";
import { tracks, users } from "../src/lib/server/db/schema.ts";

const [cmd, ...args] = process.argv.slice(2);
const OUTCOME = { importada: "importada", "ja-existia": "já existia", "sem-edicoes": "SEM EDIÇÕES" } as const;

async function listar() {
  const inDb = await db.select({ slug: tracks.slug, isPublic: tracks.isPublic }).from(tracks);
  for (const t of TRACKS) {
    const row = inDb.find((r) => r.slug === t.slug);
    const errors = validateTrack(t);
    console.log(`${t.slug.padEnd(32)} ${row ? (row.isPublic ? "publicada" : "rascunho") : "não carregada"}${errors.length ? `  (${errors.length} erros)` : ""}`);
  }
  for (const r of inDb.filter((r) => !TRACKS.some((t) => t.slug === r.slug))) console.log(`${r.slug.padEnd(32)} ${r.isPublic ? "publicada" : "rascunho"} (fora de content/)`);
}

async function carregar(slugs: string[]) {
  const selected = slugs.length ? TRACKS.filter((t) => slugs.includes(t.slug)) : TRACKS;
  const unknown = slugs.filter((s) => !TRACKS.some((t) => t.slug === s));
  if (unknown.length) throw new Error(`trilhas desconhecidas: ${unknown.join(", ")}`);
  let missing = 0;
  for (const def of selected) {
    console.log(`\n${def.title} (${def.slug})`);
    const report = await loadTrack(db, def, { delayMs: 600 });
    for (const w of report.works) {
      if (w.outcome === "sem-edicoes") missing++;
      console.log(`  ${OUTCOME[w.outcome].padEnd(11)} ${String(w.editions).padStart(2)} ed.  ${w.title}${w.matched && w.matched.title.toLowerCase() !== w.title.toLowerCase() ? `  [casou com "${w.matched.title}"]` : ""}`);
      for (const warn of w.warnings) if (!warn.startsWith("nenhuma edição")) console.log(`              atenção: ${warn}`);
    }
    console.log(`  ${report.edgesProposed} relações propostas; trilha ${report.isPublic ? "publicada" : "em rascunho"}`);
  }
  if (missing) console.log(`\n${missing} obras sem edição: ficaram só com os dados da curadoria.`);
}

async function revisar(slug: string) {
  const def = TRACKS.find((t) => t.slug === slug);
  const [track] = await db.select().from(tracks).where(eq(tracks.slug, slug));
  if (!track) throw new Error(`trilha "${slug}" não está no banco (rode carregar)`);
  console.log(`${track.title}${track.isPublic ? "" : " (rascunho)"}\n${track.description ?? ""}\n`);
  const items = await db.execute<{ stage: number; slug: string; title: string; is_optional: boolean; note: string | null; editions: number; pt: number }>(sql`
    SELECT ti.stage, w.slug, w.title, ti.is_optional, ti.note,
      (SELECT count(*)::int FROM editions e WHERE e.work_id = w.id) AS editions,
      (SELECT count(*)::int FROM editions e WHERE e.work_id = w.id AND e.lang = 'pt') AS pt
    FROM track_items ti JOIN works w ON w.id = ti.work_id WHERE ti.track_id = ${track.id} ORDER BY ti.stage, ti.is_optional, w.title`);
  let stage = 0;
  for (const i of items) {
    if (i.stage !== stage) console.log(`Etapa ${(stage = i.stage)}`);
    console.log(`  ${i.title}${i.is_optional ? " (opcional)" : ""}  ${i.editions} ed., ${i.pt} em português`);
    if (i.note) console.log(`    nota: ${i.note}`);
  }
  const edges = await db.execute<{ from: string; to: string; type: string; status: string; rationale: string | null }>(sql`
    SELECT f.title AS from, t.title AS to, e.type, e.status, e.rationale
    FROM work_edges e JOIN works f ON f.id = e.from_work_id JOIN works t ON t.id = e.to_work_id
    WHERE e.from_work_id IN (SELECT work_id FROM track_items WHERE track_id = ${track.id})
      AND e.to_work_id IN (SELECT work_id FROM track_items WHERE track_id = ${track.id})
    ORDER BY e.type, f.title`);
  const TYPE: Record<string, string> = { prerequisite: "antes de", deepens: "aprofundado por", counterpoint: "contraponto de", same_universe: "mesmo universo que", series_next: "continua em" };
  console.log("\nRelações");
  for (const e of edges) console.log(`  [${e.status}] ${e.from} ${TYPE[e.type] ?? e.type} ${e.to}\n    ${e.rationale ?? ""}`);
  if (!def) console.log("\n(trilha fora de content/)");
}

async function publicar(slug: string) {
  const [curadoria] = await db.select({ id: users.id }).from(users).where(eq(users.username, "curadoria"));
  const r = await publishTrack(db, slug, curadoria!.id);
  console.log(`publicada: ${slug} (${r.approved} relações aprovadas)`);
}

try {
  if (cmd === "listar" || !cmd) await listar();
  else if (cmd === "carregar") await carregar(args);
  else if (cmd === "revisar" && args[0]) await revisar(args[0]);
  else if (cmd === "publicar" && args[0]) await publicar(args[0]);
  else throw new Error("uso: npm run trilhas -- listar | carregar [slug ...] | revisar <slug> | publicar <slug>");
} catch (e) {
  if (e instanceof PublishError || e instanceof Error) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
  } else throw e;
} finally {
  await client.end();
}
