/**
 * Converts the Opciones de Salud intranet markdown (repo gmgallo80/onlinesalud,
 * folder `content/`) into knowledge base document definitions.
 *
 * Only customer-safe sections are taken (FAQ, prepagas, documentación,
 * aportes). Internal sales material (semáforo de patologías, cierre
 * comercial, cotizadores, promociones, excepciones) is left out on purpose.
 * Pure: the caller reads the files (see scripts/kb-import.ts).
 */

import type { KbDocumentDef } from "./manifest";

export type IntranetFile = {
  /** Path relative to `content/`, with forward slashes, e.g. "prepagas/medife/planes.md". */
  path: string;
  text: string;
};

export type IntranetSkip = { path: string; reason: "EXCLUDED" | "EMPTY" | "TOO_LARGE" };

/** Sections imported, mapped to manifest category slugs. */
const SECTION_CATEGORY: Record<string, string> = {
  "faq.md": "faq",
  prepagas: "prepagas",
  documentacion: "documentacion",
  aportes: "aportes",
};

/** Internal or price-bearing pages never imported. */
const EXCLUDED = [
  /cotizador/i,
  /promocion/i,
  /excepcion/i,
  /comision/i,
  /cierre/i,
  /aumento/i,
  /precio/i,
  /patolog/i,
  /semaforo/i,
  /ddjj/i,
  /clave-fiscal/i,
  /token/i,
  /calculadora/i,
  /datos-propios/i,
  /faltante/i,
  /descuento/i,
  /afinidad/i,
  /abacom/i,
  /cruces/i,
  /penalizac/i,
];

const PROVIDER_LABELS: Record<string, string> = {
  avalian: "Avalian",
  "av-documentacion": "Avalian",
  britanico: "Hospital Británico",
  contigo: "Contigo",
  "cristal-salud-ras": "Cristal Salud / RAS",
  hominis: "Hominis",
  medife: "Medifé",
  premedic: "Premedic",
  prevencion: "Prevención Salud",
  sancor: "SanCor Salud",
};

/** Max body length of one document (the model context takes ~60k chars). */
export const INTRANET_DOC_MAX_CHARS = 20000;
const MIN_BODY_CHARS = 120;

function splitFrontmatter(text: string): { meta: Record<string, string>; body: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (kv) meta[kv[1]!] = kv[2]!.trim().replace(/^"(.*)"$/, "$1");
  }
  return { meta, body: text.slice(m[0].length) };
}

/** Markdown → plain-ish text the model can read: no images, links keep their text. */
export function cleanIntranetMarkdown(body: string): string {
  return body
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "") // linked images
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<[^>]+>/g, "") // html tags
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1") // links → text
    .replace(/^[ \t]*👉[ \t]*/gmu, "- ")
    .replace(/^\s*\|?\s*(?:\|\s*)+$/gm, "") // empty table rows
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function seedKeyFor(path: string): string {
  return (
    "intranet." +
    path
      .replace(/\.md$/i, "")
      .replace(/\/index$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9/._-]+/g, "-")
      .replace(/\//g, ".")
  );
}

function titleFor(path: string, metaTitle: string | undefined): string {
  const parts = path.split("/");
  const base = metaTitle?.trim() || parts[parts.length - 1]!.replace(/\.md$/i, "").replace(/[-_]/g, " ");
  if (parts[0] === "prepagas" && parts.length > 2) {
    const provider = PROVIDER_LABELS[parts[1]!] ?? parts[1]!;
    return base.toLowerCase().startsWith(provider.toLowerCase()) ? base : `${provider} · ${base}`;
  }
  if (parts[0] === "documentacion" && parts[1] === "consultas" && parts.length > 2) {
    return `Trámites y padrones · ${base}`;
  }
  if (parts[0] === "documentacion" && parts.length > 2) {
    const provider = PROVIDER_LABELS[parts[1]!] ?? parts[1]!.replace(/-/g, " ");
    return `Documentación ${provider} · ${base}`;
  }
  return base;
}

export function intranetFilesToDocuments(files: readonly IntranetFile[]): {
  documents: KbDocumentDef[];
  skipped: IntranetSkip[];
} {
  const documents: KbDocumentDef[] = [];
  const skipped: IntranetSkip[] = [];
  const titles = new Map<string, number>();

  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const path = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!/\.md$/i.test(path)) continue;
    const section = path.includes("/") ? path.split("/")[0]! : path;
    const categorySlug = SECTION_CATEGORY[section];
    if (!categorySlug) continue;
    if (EXCLUDED.some((re) => re.test(path))) {
      skipped.push({ path, reason: "EXCLUDED" });
      continue;
    }
    const { meta, body } = splitFrontmatter(file.text);
    const clean = cleanIntranetMarkdown(body);
    if (clean.length < MIN_BODY_CHARS) {
      skipped.push({ path, reason: "EMPTY" });
      continue;
    }
    if (clean.length > INTRANET_DOC_MAX_CHARS) {
      skipped.push({ path, reason: "TOO_LARGE" });
      continue;
    }
    let title = titleFor(path, meta.title).slice(0, 150);
    const n = titles.get(title) ?? 0;
    titles.set(title, n + 1);
    if (n > 0) title = `${title} (${n + 1})`;
    documents.push({ seedKey: seedKeyFor(path), title, categorySlug, body: clean });
  }

  return { documents, skipped };
}
