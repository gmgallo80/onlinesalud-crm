/**
 * Pure helpers for Knowledge Base admin (no DB).
 */

export type KnowledgeDocStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

export const KB_STATUS_LABELS: Record<KnowledgeDocStatus, string> = {
  DRAFT: "Borrador",
  ACTIVE: "Activo",
  ARCHIVED: "Archivado",
};

export const KB_STATUS_HELP: Record<KnowledgeDocStatus, string> = {
  DRAFT: "Este documento todavía no será utilizado por el Asistente IA.",
  ACTIVE:
    "Este documento está autorizado para ser utilizado por el Asistente IA.",
  ARCHIVED: "Este documento está archivado y no será utilizado por el Asistente IA.",
};

const ALLOWED_TRANSITIONS: Record<
  KnowledgeDocStatus,
  readonly KnowledgeDocStatus[]
> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["DRAFT", "ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};

export function canTransitionKbStatus(
  from: KnowledgeDocStatus,
  to: KnowledgeDocStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function normalizeKbCategorySlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function validateKbDocumentInput(input: {
  title?: string | null;
  body?: string | null;
}): { ok: true } | { ok: false; error: string } {
  const title = (input.title ?? "").trim();
  const body = (input.body ?? "").trim();
  if (!title) return { ok: false, error: "El título es obligatorio." };
  if (!body) return { ok: false, error: "El contenido es obligatorio." };
  return { ok: true };
}

export function summarizeKbDocuments(
  docs: Array<{ status: KnowledgeDocStatus }>
): {
  total: number;
  draft: number;
  active: number;
  archived: number;
} {
  let draft = 0;
  let active = 0;
  let archived = 0;
  for (const d of docs) {
    if (d.status === "DRAFT") draft += 1;
    else if (d.status === "ACTIVE") active += 1;
    else if (d.status === "ARCHIVED") archived += 1;
  }
  return { total: docs.length, draft, active, archived };
}

export type SeedRegistryLookup = {
  seedKey: string;
  contentHash: string;
  versionAtSeed: number;
};

/** Map documentId → seed registry entry for UI badges. */
export function indexSeedRegistryByDocumentId(
  documents: Record<
    string,
    { documentId: string; contentHash: string; versionAtSeed: number }
  >
): Map<string, SeedRegistryLookup> {
  const map = new Map<string, SeedRegistryLookup>();
  for (const [seedKey, entry] of Object.entries(documents)) {
    map.set(entry.documentId, {
      seedKey,
      contentHash: entry.contentHash,
      versionAtSeed: entry.versionAtSeed,
    });
  }
  return map;
}
