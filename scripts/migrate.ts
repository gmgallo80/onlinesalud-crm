/**
 * CLI: apply src/db/migrations with drizzle-orm's migrator (same journal as
 * drizzle-kit) and print the real Postgres error if it fails — drizzle-kit's
 * spinner hides it.
 */
import "dotenv/config";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const client = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const [who] = await client`select current_user as "user", current_database() as db`;
    console.log(`connected as ${who.user} to ${who.db}`);
    // Same journal location as drizzle.config.ts (public: no CREATE SCHEMA needed).
    await migrate(drizzle(client), {
      migrationsFolder: path.join(process.cwd(), "src/db/migrations"),
      migrationsSchema: "public",
      migrationsTable: "__drizzle_migrations",
    });
    const [row] = await client`select count(*)::int as n from public.__drizzle_migrations`;
    console.log(`migrations applied: ${row.n}`);
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  const e = err as { message?: string; code?: string; detail?: string; hint?: string; cause?: { message?: string; code?: string } };
  console.error(`migrate failed: ${e.message ?? err}`);
  if (e.cause?.message) console.error(`cause: ${e.cause.code ?? ""} ${e.cause.message}`);
  if (e.code) console.error(`code: ${e.code}`);
  if (e.detail) console.error(`detail: ${e.detail}`);
  if (e.hint) console.error(`hint: ${e.hint}`);
  process.exit(1);
});
