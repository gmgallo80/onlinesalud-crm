/**
 * CLI: apply src/db/migrations (drizzle journal format) without CREATE SCHEMA.
 *
 * drizzle's migrator always runs `CREATE SCHEMA IF NOT EXISTS`, which Plesk's
 * PostgreSQL users may not be allowed to do even for "public". This runner
 * keeps the same journal table/hash format (public.__drizzle_migrations), runs
 * each pending migration in one transaction and prints the real Postgres error.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

type Journal = { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const dir = path.join(process.cwd(), "src/db/migrations");
  const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as Journal;

  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const [who] = await sql`select current_user as "user", current_database() as db`;
    console.log(`connected as ${who.user} to ${who.db}`);
    await sql`create table if not exists public.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`;
    const done = new Set((await sql`select hash from public.__drizzle_migrations`).map((r) => r.hash as string));

    let applied = 0;
    for (const entry of journal.entries) {
      const text = readFileSync(path.join(dir, `${entry.tag}.sql`), "utf8");
      const hash = createHash("sha256").update(text).digest("hex");
      if (done.has(hash)) continue;
      const statements = text.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
      await sql.begin(async (tx) => {
        for (const statement of statements) await tx.unsafe(statement);
        await tx`insert into public.__drizzle_migrations (hash, created_at) values (${hash}, ${entry.when})`;
      });
      console.log(`applied ${entry.tag} (${statements.length} statements)`);
      applied++;
    }
    console.log(applied ? `done: ${applied} migration(s) applied` : "up to date: nothing to apply");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  const e = err as { message?: string; code?: string; detail?: string; hint?: string };
  console.error(`migrate failed: ${e.message ?? err}`);
  if (e.code) console.error(`code: ${e.code}`);
  if (e.detail) console.error(`detail: ${e.detail}`);
  if (e.hint) console.error(`hint: ${e.hint}`);
  process.exit(1);
});
