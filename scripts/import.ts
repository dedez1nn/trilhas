/**
 * Busca no catálogo e importa uma obra das fontes externas.
 *
 *   npm run import -- "cartas a lucilio"              lista o que dá para importar
 *   npm run import -- "cartas a lucilio" --pick 1     importa o grupo 1
 *   npm run import -- "cartas a lucilio" --pick 1 --dry-run   mostra sem gravar
 */
import { importGroup } from "../src/lib/server/catalog/import.ts";
import { searchCatalog } from "../src/lib/server/catalog/search.ts";
import { client, db } from "../src/lib/server/db/client.ts";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const pickIdx = args.indexOf("--pick");
const pick = pickIdx >= 0 ? Number(args[pickIdx + 1]) : null;
const query = args.filter((a, i) => !a.startsWith("--") && !(pickIdx >= 0 && i === pickIdx + 1)).join(" ");
if (!query) {
  console.error('uso: npm run import -- "termo" [--pick N] [--dry-run]');
  process.exit(1);
}

class DryRun extends Error {}

try {
  const r = await searchCatalog(db, query, { forceExternal: true });
  for (const w of r.warnings) console.warn(`aviso: ${w}`);
  if (r.local.length) {
    console.log("já no catálogo:");
    for (const w of r.local.slice(0, 5)) console.log(`   - ${w.localTitle ?? w.title} (${w.slug})`);
  }
  if (r.external.length === 0) {
    console.log("nada novo para importar");
  } else if (pick === null) {
    console.log("para importar:");
    r.external.forEach((g, i) =>
      console.log(
        `  ${i + 1}. ${g.title}, ${g.authors.join(", ") || "autor desconhecido"} (${g.editions.length} ed.)${g.derivative ? " [resumo/guia]" : ""}`,
      ),
    );
    console.log('\nescolha com --pick N (e --dry-run para só simular)');
  } else {
    const g = r.external[pick - 1];
    if (!g) throw new Error(`não há grupo ${pick}`);
    let res: Awaited<ReturnType<typeof importGroup>> | undefined;
    try {
      await db.transaction(async (tx) => {
        res = await importGroup(tx, g);
        if (flag("--dry-run")) throw new DryRun(); // desfaz tudo
      });
    } catch (e) {
      if (!(e instanceof DryRun)) throw e;
    }
    if (!res) throw new Error("importação não retornou resultado");
    console.log(`${flag("--dry-run") ? "[simulação] " : ""}${res.created ? "obra nova" : "obra existente"}: ${res.slug}`);
    console.log(`  critério: ${res.match.kind} (${res.match.detail})`);
    console.log(`  edições: ${res.editionsAdded.length} novas, ${res.editionsSkipped.length} já cadastradas`);
    for (const c of res.conflicts) console.log(`  conflito: ISBN ${c.isbn13} já é de ${c.slug}, não foi movido`);
    for (const c of res.duplicateCandidates) console.log(`  possível duplicata: ${c.title} (${c.slug}, ${c.score})`);
  }
} finally {
  await client.end();
}
