import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

const client = connectionString
  ? postgres(connectionString, { prepare: false, max: 10 })
  : null;

if (
  !connectionString &&
  process.env.NODE_ENV === "production" &&
  process.env.NEXT_PHASE !== "phase-production-build"
) {
  console.warn("[db] DATABASE_URL is not set");
}

export const db = client
  ? drizzle(client, { schema })
  : (null as unknown as ReturnType<typeof drizzle<typeof schema>>);

export function isDbConfigured(): boolean {
  return Boolean(connectionString && client);
}

export type Database = NonNullable<typeof db>;

/** Transaction callback client — compatible with service helpers inside db.transaction(). */
export type DbTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];

export type DbClient = Database | DbTransaction;
