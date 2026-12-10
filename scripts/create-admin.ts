/**
 * CLI: first production setup — organization, catalog, email templates and the
 * first ADMIN user. Safe to re-run: it never changes an existing user or
 * overwrites the catalog / templates (it only fills them when empty).
 *
 *   ADMIN_EMAIL=gerardo@onlinesalud.com.ar ADMIN_NAME="Gerardo Gallo" \
 *     npm run admin:create
 *
 * The password is read from ADMIN_PASSWORD or, if unset, from stdin (one line),
 * so it does not have to appear in the shell history:
 *
 *   printf '%s\n' "$PASS" | ADMIN_EMAIL=... ADMIN_NAME=... npm run admin:create
 */
import "dotenv/config";
import { config } from "dotenv";

if (process.env.NODE_ENV !== "production") config({ path: ".env.local", override: true });

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { normalizeEmail } from "@/lib/email";
import { ensureDefaultEmailTemplates } from "@/services/email";
import { ensureDefaultProviders } from "@/services/health-providers";

async function readStdinLine(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0] ?? "";
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required.");
  const slug = process.env.NEXT_PUBLIC_ORG_SLUG || "onlinesalud";
  const email = normalizeEmail(process.env.ADMIN_EMAIL) ?? "";
  const fullName = (process.env.ADMIN_NAME ?? "").trim();
  const password = process.env.ADMIN_PASSWORD || (await readStdinLine());

  if (!email || !email.includes("@")) throw new Error("ADMIN_EMAIL is required.");
  if (!fullName) throw new Error("ADMIN_NAME is required.");
  if (password.length < 10) throw new Error("The password must have at least 10 characters (ADMIN_PASSWORD or stdin).");

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });
  try {
    let [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, slug));
    if (!org) {
      [org] = await db.insert(schema.organizations).values({ name: "Opciones de Salud", slug }).returning();
      console.log(`Organización creada: ${slug}`);
    } else {
      console.log(`Organización existente: ${slug}`);
    }

    await ensureDefaultProviders(db, org.id);
    await ensureDefaultEmailTemplates(db, org.id);
    console.log("Catálogo de prepagas y plantillas de email: listos (no se pisa lo existente).");

    const [existing] = await db
      .select({ id: schema.users.id, role: schema.users.role })
      .from(schema.users)
      .where(and(eq(schema.users.organizationId, org.id), eq(schema.users.email, email)));
    if (existing) {
      console.log(`El usuario ${email} ya existe (rol ${existing.role}); no se modificó.`);
      return;
    }
    await db.insert(schema.users).values({
      organizationId: org.id,
      email,
      fullName,
      role: "ADMIN",
      passwordHash: await hashPassword(password),
    });
    console.log(`Usuario ADMIN creado: ${email}`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
