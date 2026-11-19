/**
 * Roda os testes num banco separado (<banco>_test), recriado do zero a cada
 * execução: migrations + seed. O banco de desenvolvimento não é tocado.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const devUrl = process.env.DATABASE_URL;
if (!devUrl) throw new Error("DATABASE_URL não definida");
const testUrl = new URL(process.env.TEST_DATABASE_URL ?? devUrl);
if (!process.env.TEST_DATABASE_URL) testUrl.pathname = `${testUrl.pathname}_test`;
const testDb = testUrl.pathname.slice(1);
if (testUrl.toString() === devUrl) throw new Error("o banco de testes não pode ser o de desenvolvimento");
if (!/^[a-z0-9_]+$/.test(testDb)) throw new Error(`nome de banco inesperado: ${testDb}`);

const admin = postgres(devUrl, { onnotice: () => {} });
try {
  await admin.unsafe(`DROP DATABASE IF EXISTS ${testDb} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${testDb}`);
} finally {
  await admin.end();
}

const conn = postgres(testUrl.toString(), { max: 1, onnotice: () => {} });
try {
  await migrate(drizzle(conn), { migrationsFolder: "drizzle" });
} finally {
  await conn.end();
}

const env = { ...process.env, DATABASE_URL: testUrl.toString() };
const run = (args: string[]) => spawnSync("npx", ["tsx", ...args], { stdio: "inherit", env }).status ?? 1;

if (run(["scripts/seed.ts"]) !== 0) process.exit(1);
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts")).map((f) => `tests/${f}`);
process.exit(run(["--test", "--test-concurrency=1", ...files]));
