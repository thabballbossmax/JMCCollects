import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");

// Reuse one connection pool across hot reloads in dev.
const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
const client =
  g.__pg ??
  postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 5),
    onnotice: () => {},
    // Supabase/Neon poolers (pgbouncer transaction mode) don't support prepared statements
    prepare: !/pooler|pgbouncer|:6543/.test(url),
  });
if (process.env.NODE_ENV !== "production") g.__pg = client;

export const db = drizzle(client, { schema });
export const sql = client;
export * as t from "./schema";
