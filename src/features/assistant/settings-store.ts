/**
 * DB-backed assistant settings + knowledge CRUD helpers (org-scoped).
 */

import { and, asc, desc, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import {
  knowledgeCategories,
  knowledgeDocuments,
  knowledgeDocumentVersions,
  settings,
} from "@/db/schema";
import {
  canTransitionKbStatus,
  normalizeKbCategorySlug,
  validateKbDocumentInput,
  type KnowledgeDocStatus,
} from "@/features/assistant/kb-admin";
import { KB_SEED_REGISTRY_KEY } from "@/features/assistant/kb-seed/manifest";
import {
  parseKbSeedRegistry,
  type KbSeedRegistry,
} from "@/features/assistant/kb-seed/registry";
import {
  DEFAULT_ASSISTANT_ORG_SETTINGS,
  parseAssistantOrgSettings,
  type AssistantOrgSettings,
} from "@/features/assistant/org-settings";

const SETTINGS_KEY = "assistant";

export type KnowledgeUpdateResult =
  | { ok: true; document: typeof knowledgeDocuments.$inferSelect }
  | {
      ok: false;
      error:
        | "NOT_FOUND"
        | "VERSION_CONFLICT"
        | "VALIDATION"
        | "INVALID_CATEGORY"
        | "INVALID_TRANSITION";
      message: string;
    };

export async function getAssistantOrgSettings(
  db: DbClient,
  organizationId: string
): Promise<AssistantOrgSettings> {
  try {
    const [row] = await db
      .select()
      .from(settings)
      .where(
        and(
          eq(settings.organizationId, organizationId),
          eq(settings.key, SETTINGS_KEY)
        )
      )
      .limit(1);

    // Legacy business_hours still honored if assistant settings absent —
    // but aiMode stays OFF (fail closed).
    if (!row) {
      const [hoursRow] = await db
        .select()
        .from(settings)
        .where(
          and(
            eq(settings.organizationId, organizationId),
            eq(settings.key, "business_hours")
          )
        )
        .limit(1);
      const parsed = parseAssistantOrgSettings(null);
      if (hoursRow?.value) {
        parsed.businessHours =
          hoursRow.value as AssistantOrgSettings["businessHours"];
      }
      return parsed;
    }

    return parseAssistantOrgSettings(row.value);
  } catch {
    // FAIL CLOSED: never escalate to AUTO_AFTER_HOURS on read errors
    return structuredClone(DEFAULT_ASSISTANT_ORG_SETTINGS);
  }
}

export async function saveAssistantOrgSettings(
  db: DbClient,
  organizationId: string,
  next: AssistantOrgSettings
): Promise<void> {
  const existing = await db
    .select({ id: settings.id })
    .from(settings)
    .where(
      and(
        eq(settings.organizationId, organizationId),
        eq(settings.key, SETTINGS_KEY)
      )
    )
    .limit(1);

  const value = next as unknown as Record<string, unknown>;
  if (existing[0]) {
    await db
      .update(settings)
      .set({ value, updatedAt: new Date() })
      .where(eq(settings.id, existing[0].id));
  } else {
    await db.insert(settings).values({
      organizationId,
      key: SETTINGS_KEY,
      value,
    });
  }

  // Keep legacy key in sync for existing AI hours helpers
  await upsertSetting(db, organizationId, "business_hours", next.businessHours as unknown as Record<string, unknown>);
}

async function upsertSetting(
  db: DbClient,
  organizationId: string,
  key: string,
  value: Record<string, unknown>
) {
  const [row] = await db
    .select({ id: settings.id })
    .from(settings)
    .where(
      and(eq(settings.organizationId, organizationId), eq(settings.key, key))
    )
    .limit(1);
  if (row) {
    await db
      .update(settings)
      .set({ value, updatedAt: new Date() })
      .where(eq(settings.id, row.id));
  } else {
    await db.insert(settings).values({ organizationId, key, value });
  }
}

export async function listKnowledgeCategories(
  db: DbClient,
  organizationId: string
) {
  return db
    .select()
    .from(knowledgeCategories)
    .where(eq(knowledgeCategories.organizationId, organizationId))
    .orderBy(asc(knowledgeCategories.name));
}

export async function getKnowledgeDocument(
  db: DbClient,
  organizationId: string,
  documentId: string
) {
  const [row] = await db
    .select()
    .from(knowledgeDocuments)
    .where(
      and(
        eq(knowledgeDocuments.id, documentId),
        eq(knowledgeDocuments.organizationId, organizationId)
      )
    )
    .limit(1);
  return row ?? null;
}

export async function listKnowledgeDocumentVersions(
  db: DbClient,
  organizationId: string,
  documentId: string
) {
  // Ensure document belongs to org first
  const doc = await getKnowledgeDocument(db, organizationId, documentId);
  if (!doc) return [];
  return db
    .select()
    .from(knowledgeDocumentVersions)
    .where(
      and(
        eq(knowledgeDocumentVersions.documentId, documentId),
        eq(knowledgeDocumentVersions.organizationId, organizationId)
      )
    )
    .orderBy(desc(knowledgeDocumentVersions.version));
}

export async function loadKbSeedRegistry(
  db: DbClient,
  organizationId: string
): Promise<KbSeedRegistry> {
  const [row] = await db
    .select()
    .from(settings)
    .where(
      and(
        eq(settings.organizationId, organizationId),
        eq(settings.key, KB_SEED_REGISTRY_KEY)
      )
    )
    .limit(1);
  return parseKbSeedRegistry(row?.value ?? null);
}

async function assertCategoryInOrg(
  db: DbClient,
  organizationId: string,
  categoryId: string | null | undefined
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (categoryId === undefined || categoryId === null || categoryId === "") {
    return { ok: true };
  }
  const [cat] = await db
    .select({ id: knowledgeCategories.id })
    .from(knowledgeCategories)
    .where(
      and(
        eq(knowledgeCategories.id, categoryId),
        eq(knowledgeCategories.organizationId, organizationId)
      )
    )
    .limit(1);
  if (!cat) {
    return {
      ok: false,
      message: "La categoría no pertenece a esta organización.",
    };
  }
  return { ok: true };
}

export async function createKnowledgeCategory(
  db: DbClient,
  input: {
    organizationId: string;
    name: string;
    slug: string;
    description?: string;
  }
) {
  const name = input.name.trim();
  const slug = normalizeKbCategorySlug(input.slug);
  if (!name) throw new Error("El nombre de la categoría es obligatorio.");
  if (!slug) throw new Error("El slug de la categoría es obligatorio.");

  const [existing] = await db
    .select({ id: knowledgeCategories.id })
    .from(knowledgeCategories)
    .where(
      and(
        eq(knowledgeCategories.organizationId, input.organizationId),
        eq(knowledgeCategories.slug, slug)
      )
    )
    .limit(1);
  if (existing) {
    throw new Error("Ya existe una categoría con ese slug en la organización.");
  }

  const [row] = await db
    .insert(knowledgeCategories)
    .values({
      organizationId: input.organizationId,
      name,
      slug,
      description: input.description,
    })
    .returning();
  return row;
}

export async function createKnowledgeDocument(
  db: DbClient,
  input: {
    organizationId: string;
    categoryId?: string | null;
    title: string;
    body: string;
    status?: KnowledgeDocStatus;
    userId?: string | null;
  }
) {
  const validation = validateKbDocumentInput(input);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const status: KnowledgeDocStatus = input.status ?? "DRAFT";
  const catCheck = await assertCategoryInOrg(
    db,
    input.organizationId,
    input.categoryId
  );
  if (!catCheck.ok) throw new Error(catCheck.message);

  const [row] = await db
    .insert(knowledgeDocuments)
    .values({
      organizationId: input.organizationId,
      categoryId: input.categoryId ?? null,
      title: input.title.trim(),
      body: input.body.trim(),
      status,
      version: 1,
      createdById: input.userId ?? null,
      updatedById: input.userId ?? null,
      publishedAt: status === "ACTIVE" ? new Date() : null,
    })
    .returning();

  if (row) {
    await db.insert(knowledgeDocumentVersions).values({
      documentId: row.id,
      organizationId: input.organizationId,
      version: 1,
      title: row.title,
      body: row.body,
      status: row.status,
      createdById: input.userId ?? null,
    });
  }
  return row;
}

/**
 * Update KB document with versioning.
 * Pass `expectedVersion` for optimistic concurrency (recommended).
 * Does NOT touch kb_seed_registry (manual edits stay detectable by seed).
 */
export async function updateKnowledgeDocument(
  db: DbClient,
  input: {
    organizationId: string;
    documentId: string;
    title?: string;
    body?: string;
    status?: KnowledgeDocStatus;
    categoryId?: string | null;
    userId?: string | null;
    /** When set, update only if current.version matches (optimistic lock). */
    expectedVersion?: number;
  }
): Promise<KnowledgeUpdateResult> {
  const [current] = await db
    .select()
    .from(knowledgeDocuments)
    .where(
      and(
        eq(knowledgeDocuments.id, input.documentId),
        eq(knowledgeDocuments.organizationId, input.organizationId)
      )
    )
    .limit(1);
  if (!current) {
    return {
      ok: false,
      error: "NOT_FOUND",
      message: "Documento no encontrado en esta organización.",
    };
  }

  if (
    typeof input.expectedVersion === "number" &&
    input.expectedVersion !== current.version
  ) {
    return {
      ok: false,
      error: "VERSION_CONFLICT",
      message:
        "Este documento fue modificado por otra persona. Recargá la versión más reciente antes de guardar.",
    };
  }

  const title = input.title !== undefined ? input.title.trim() : current.title;
  const body = input.body !== undefined ? input.body.trim() : current.body;
  const status = (input.status ?? current.status) as KnowledgeDocStatus;
  const categoryId =
    input.categoryId === undefined ? current.categoryId : input.categoryId;

  const validation = validateKbDocumentInput({ title, body });
  if (!validation.ok) {
    return { ok: false, error: "VALIDATION", message: validation.error };
  }

  if (!canTransitionKbStatus(current.status as KnowledgeDocStatus, status)) {
    return {
      ok: false,
      error: "INVALID_TRANSITION",
      message: `Transición de estado no permitida: ${current.status} → ${status}.`,
    };
  }

  const catCheck = await assertCategoryInOrg(
    db,
    input.organizationId,
    categoryId
  );
  if (!catCheck.ok) {
    return {
      ok: false,
      error: "INVALID_CATEGORY",
      message: catCheck.message,
    };
  }

  const nextVersion = current.version + 1;
  const whereClause =
    typeof input.expectedVersion === "number"
      ? and(
          eq(knowledgeDocuments.id, current.id),
          eq(knowledgeDocuments.organizationId, input.organizationId),
          eq(knowledgeDocuments.version, input.expectedVersion)
        )
      : and(
          eq(knowledgeDocuments.id, current.id),
          eq(knowledgeDocuments.organizationId, input.organizationId)
        );

  const [row] = await db
    .update(knowledgeDocuments)
    .set({
      title,
      body,
      status,
      categoryId,
      version: nextVersion,
      updatedById: input.userId ?? null,
      publishedAt:
        status === "ACTIVE"
          ? (current.publishedAt ?? new Date())
          : current.publishedAt,
      updatedAt: new Date(),
    })
    .where(whereClause)
    .returning();

  if (!row) {
    return {
      ok: false,
      error: "VERSION_CONFLICT",
      message:
        "Este documento fue modificado por otra persona. Recargá la versión más reciente antes de guardar.",
    };
  }

  await db.insert(knowledgeDocumentVersions).values({
    documentId: current.id,
    organizationId: input.organizationId,
    version: nextVersion,
    title,
    body,
    status,
    createdById: input.userId ?? null,
  });

  return { ok: true, document: row };
}

export async function listKnowledgeDocuments(
  db: DbClient,
  organizationId: string
) {
  return db
    .select()
    .from(knowledgeDocuments)
    .where(eq(knowledgeDocuments.organizationId, organizationId))
    .orderBy(desc(knowledgeDocuments.updatedAt));
}

export { DEFAULT_ASSISTANT_ORG_SETTINGS };
