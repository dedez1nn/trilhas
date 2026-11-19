/** Uso: npm run search -- "epicteto" */
import { client, db } from "../src/lib/server/db/client.ts";
import { searchWorks } from "../src/lib/server/queries/search.ts";

const query = process.argv.slice(2).join(" ");
if (!query) {
  console.error('uso: npm run search -- "termo de busca"');
  process.exit(1);
}

try {
  const results = await searchWorks(db, query);
  if (results.length === 0) console.log("nenhum resultado");
  for (const r of results) {
    const year = r.firstPublished == null ? "" : r.firstPublished < 0 ? ` (${-r.firstPublished} a.C.)` : ` (${r.firstPublished})`;
    console.log(`${r.score.toFixed(2)}  ${r.localTitle ?? r.title}${year}, ${r.authors.join(", ")}`);
  }
} finally {
  await client.end();
}
