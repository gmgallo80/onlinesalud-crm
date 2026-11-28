/**
 * CLI: regenerate kb/intranet-snapshot.json from the intranet repo.
 *
 *   npm run kb:snapshot -- --from ../onlinesalud/content
 *
 * Reads the markdown of gmgallo80/onlinesalud (`content/`), keeps only the
 * customer-safe sections and writes the cleaned documents. Commit the file;
 * then run `npm run kb:import` to load them as DRAFT.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { intranetFilesToDocuments } from "../src/features/assistant/kb-seed/intranet-content";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const from = resolve(arg("--from") ?? "../onlinesalud/content");
const out = resolve(arg("--out") ?? "kb/intranet-snapshot.json");

const files = walk(from)
  .filter((p) => p.endsWith(".md"))
  .map((p) => ({ path: relative(from, p).split("\\").join("/"), text: readFileSync(p, "utf8") }));
const { documents, skipped } = intranetFilesToDocuments(files);

writeFileSync(
  out,
  JSON.stringify({ source: "gmgallo80/onlinesalud content/", generatedAt: new Date().toISOString(), documents }, null, 1) + "\n"
);
console.log(`Documentos: ${documents.length} · omitidos: ${skipped.length}`);
for (const s of skipped.filter((x) => x.reason !== "EMPTY")) console.log(`  omitido (${s.reason}): ${s.path}`);
console.log(`Escrito: ${out}`);
