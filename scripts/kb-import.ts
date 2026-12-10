/**
 * CLI: Opciones de Salud knowledge base importer.
 *
 *   npm run kb:import              # dry-run (no DB writes)
 *   npm run kb:import -- --execute # create DRAFT docs for org slug=onlinesalud
 *   npm run kb:import -- --only-policies
 *
 * Imports the assistant policies plus the intranet snapshot
 * (kb/intranet-snapshot.json, see kb:snapshot). Never activates documents and
 * never changes AI_MODE: an admin reviews and activates them in
 * Configuración → Asistente IA → Base de conocimiento.
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { existsSync, readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { KB_BASE_DOCUMENTS, type KbDocumentDef } from "@/features/assistant/kb-seed/manifest";
import { formatKbSeedReport, seedKnowledgeBase } from "@/features/assistant/kb-seed/seed-kb";

function loadSnapshot(path: string): KbDocumentDef[] {
  if (!existsSync(path)) {
    console.warn(`No existe ${path}: se importan solo las políticas del asistente.`);
    return [];
  }
  const data = JSON.parse(readFileSync(path, "utf8")) as { documents?: KbDocumentDef[] };
  return Array.isArray(data.documents) ? data.documents : [];
}

async function main() {
  const execute = process.argv.includes("--execute");
  const onlyPolicies = process.argv.includes("--only-policies");
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required. Set it in .env or .env.local");
    process.exit(1);
  }

  const documents = [
    ...KB_BASE_DOCUMENTS,
    ...(onlyPolicies ? [] : loadSnapshot("kb/intranet-snapshot.json")),
  ];

  const client = postgres(url, { prepare: false, max: 1 });
  const db = drizzle(client, { schema });

  try {
    const report = await seedKnowledgeBase(db, {
      execute,
      orgSlug: process.env.NEXT_PUBLIC_ORG_SLUG || undefined,
      documents,
    });
    console.log(formatKbSeedReport(report));
    if (report.error) process.exitCode = 1;
    else if (report.documents.conflict > 0 && execute) process.exitCode = 2;
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
