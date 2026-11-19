import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL não definida (copie .env.example para .env)");

export const client = postgres(url, { onnotice: () => {} });
export const db = drizzle(client, { schema });
export type DB = typeof db;
