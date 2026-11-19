/** Uso: npm run search:external -- "meditacoes marco aurelio" [--editions] */
import { client, db } from "../src/lib/server/db/client.ts";
import { searchExternal } from "../src/lib/server/external/search.ts";

const args = process.argv.slice(2);
const showEditions = args.includes("--editions");
const query = args.filter((a) => a !== "--editions").join(" ");
if (!query) {
  console.error('uso: npm run search:external -- "termo de busca" [--editions]');
  process.exit(1);
}

try {
  const started = Date.now();
  const { groups, warnings } = await searchExternal(query, { db });
  for (const w of warnings) console.warn(`aviso: ${w}`);
  if (groups.length === 0) console.log("nenhum resultado");
  for (const g of groups) {
    const year = g.earliestEditionYear ? `, ed. desde ${g.earliestEditionYear}` : "";
    const langs = [...new Set(g.editions.map((e) => e.lang ?? "?"))].join("/");
    console.log(`${g.score.toFixed(2)}  ${g.title}, ${g.authors.join(", ") || "autor desconhecido"} (${g.editions.length} ed. ${langs}${year})`);
    if (showEditions)
      for (const e of g.editions)
        console.log(`        ${e.isbn13}  ${e.title}${e.editionNote ? ` [${e.editionNote}]` : ""}, ${e.publisher ?? "editora ?"}, ${e.year ?? "?"}, ${e.pageCount ?? "?"} p.`);
  }
  console.log(`(${Date.now() - started} ms)`);
} finally {
  await client.end();
}
