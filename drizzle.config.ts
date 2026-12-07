import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

/**
 * Env load order for migrations:
 * - Always load `.env` first (server / production).
 * - In non-production, `.env.local` overrides (local Docker defaults).
 *
 * On Plesk/production: do NOT keep a `.env.local` with localhost DATABASE_URL,
 * or migrations will try 127.0.0.1 and fail.
 */
config({ path: ".env" });
if (process.env.NODE_ENV !== "production") {
  config({ path: ".env.local", override: true });
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "DATABASE_URL is not set. Configure .env (production) or .env.local (dev)."
  );
}

export default defineConfig({
  schema: ["./src/db/schema.ts", "./src/db/contact-records.ts", "./src/db/agenda.ts", "./src/db/contact-tags.ts", "./src/db/sales.ts", "./src/db/automation.ts"],
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: databaseUrl,
  },
  // Plesk's database users cannot CREATE SCHEMA, so the journal table lives in
  // public instead of drizzle-kit's default "drizzle" schema.
  migrations: { schema: "public", table: "__drizzle_migrations" },
  verbose: true,
  strict: true,
});
