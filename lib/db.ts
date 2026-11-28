import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

let cached: PostgresJsDatabase<typeof schema> | null = null;

export function db() {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL ausente. Copie .env.example para .env e rode npm run db:push.");
  }
  const client = postgres(url, { max: 3, prepare: false });
  cached = drizzle(client, { schema });
  return cached;
}
