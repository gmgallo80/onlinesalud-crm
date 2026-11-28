"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import { assistantSuggestions } from "@/db/schema";
import {
  canTransitionKbStatus,
  normalizeKbCategorySlug,
  validateKbDocumentInput,
  type KnowledgeDocStatus,
} from "@/features/assistant/kb-admin";
import { applySuggestionDecision } from "@/features/assistant/suggestions";
import {
  getAssistantOrgSettings,
  saveAssistantOrgSettings,
  createKnowledgeCategory,
  createKnowledgeDocument,
  updateKnowledgeDocument,
  getKnowledgeDocument,
  listKnowledgeDocumentVersions,
} from "@/features/assistant/settings-store";
import type { AssistantOrgSettings } from "@/features/assistant/org-settings";
import { isNormalizedWhatsAppPhone, normalizePhone } from "@/lib/phone";
import { runAssistantSimulation } from "@/features/assistant/simulation/run-simulation";
import { validateSimulationActionInput } from "@/features/assistant/simulation/session-validation";
import type { SimulationSessionState } from "@/features/assistant/simulation/types";
import type { AssistantMessageType } from "@/features/assistant/types";
import { canAccessAiPending, canManageAssistant } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { logActivity } from "@/services/activities";

export async function saveAssistantSettingsAction(
  partial: Partial<AssistantOrgSettings>
) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };

  const orgId = await getDefaultOrganizationId();
  const current = await getAssistantOrgSettings(db, orgId);
  const next: AssistantOrgSettings = {
    ...current,
    ...partial,
    budget: { ...current.budget, ...partial.budget },
    models: { ...current.models, ...partial.models },
    businessHours: partial.businessHours ?? current.businessHours,
  };
  if (next.testPhone !== undefined && typeof next.testPhone !== "string") {
    return { ok: false as const, error: "El número de prueba no es válido." };
  }
  if (next.aiMode === "TEST_ONLY" && (!next.testPhone || !isNormalizedWhatsAppPhone(next.testPhone))) {
    return { ok: false as const, error: "Ingresá tu número de WhatsApp de prueba con código de país y área." };
  }
  if (next.testPhone) next.testPhone = normalizePhone(next.testPhone);
  await saveAssistantOrgSettings(db, orgId, next);
  revalidatePath("/admin/settings/assistant");
  return { ok: true as const };
}

export async function createKbCategoryAction(input: {
  name: string;
  slug: string;
  description?: string;
}) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };
  const orgId = await getDefaultOrganizationId();
  try {
    await createKnowledgeCategory(db, {
      organizationId: orgId,
      name: input.name,
      slug: normalizeKbCategorySlug(input.slug),
      description: input.description,
    });
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "No se pudo crear la categoría",
    };
  }
  revalidatePath("/admin/settings/assistant");
  return { ok: true as const };
}

export async function createKbDocumentAction(input: {
  title: string;
  body: string;
  categoryId?: string;
  status?: KnowledgeDocStatus;
}) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };

  const validation = validateKbDocumentInput(input);
  if (!validation.ok) return { ok: false as const, error: validation.error };

  // Force safe default — never create ACTIVE unless explicitly requested;
  // UI defaults to DRAFT. Still validate status if provided.
  const status: KnowledgeDocStatus = input.status ?? "DRAFT";

  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);
  try {
    await createKnowledgeDocument(db, {
      organizationId: orgId,
      title: input.title,
      body: input.body,
      categoryId: input.categoryId || null,
      status,
      userId,
    });
  } catch (e) {
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "No se pudo crear el documento",
    };
  }
  revalidatePath("/admin/settings/assistant");
  return { ok: true as const };
}

export async function updateKbDocumentAction(input: {
  documentId: string;
  title?: string;
  body?: string;
  status?: KnowledgeDocStatus;
  categoryId?: string | null;
  expectedVersion: number;
}) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  const result = await updateKnowledgeDocument(db, {
    organizationId: orgId,
    documentId: input.documentId,
    title: input.title,
    body: input.body,
    status: input.status,
    categoryId: input.categoryId,
    userId,
    expectedVersion: input.expectedVersion,
  });

  if (!result.ok) {
    return { ok: false as const, error: result.message, code: result.error };
  }

  revalidatePath("/admin/settings/assistant");
  return {
    ok: true as const,
    version: result.document.version,
    status: result.document.status as KnowledgeDocStatus,
    updatedAt: result.document.updatedAt.toISOString(),
  };
}

export async function changeKbDocumentStatusAction(input: {
  documentId: string;
  status: KnowledgeDocStatus;
  expectedVersion: number;
}) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };

  const orgId = await getDefaultOrganizationId();
  const current = await getKnowledgeDocument(db, orgId, input.documentId);
  if (!current) {
    return { ok: false as const, error: "Documento no encontrado" };
  }
  if (
    !canTransitionKbStatus(
      current.status as KnowledgeDocStatus,
      input.status
    )
  ) {
    return {
      ok: false as const,
      error: `Transición no permitida: ${current.status} → ${input.status}`,
    };
  }

  return updateKbDocumentAction({
    documentId: input.documentId,
    status: input.status,
    expectedVersion: input.expectedVersion,
  });
}

export async function getKbDocumentDetailAction(documentId: string) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };
  const orgId = await getDefaultOrganizationId();
  const doc = await getKnowledgeDocument(db, orgId, documentId);
  if (!doc) return { ok: false as const, error: "Documento no encontrado" };
  const versions = await listKnowledgeDocumentVersions(db, orgId, documentId);
  return {
    ok: true as const,
    document: {
      id: doc.id,
      title: doc.title,
      body: doc.body,
      status: doc.status as KnowledgeDocStatus,
      version: doc.version,
      categoryId: doc.categoryId,
      updatedAt: doc.updatedAt.toISOString(),
      createdAt: doc.createdAt.toISOString(),
    },
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      title: v.title,
      body: v.body,
      status: v.status as KnowledgeDocStatus,
      createdAt: v.createdAt.toISOString(),
    })),
  };
}

export async function decideSuggestionAction(input: {
  suggestionId: string;
  decision: "USED" | "EDITED" | "DISCARDED";
  editedBody?: string;
}) {
  const session = await requireAuth();
  if (!canAccessAiPending(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  const [row] = await db
    .select()
    .from(assistantSuggestions)
    .where(
      and(
        eq(assistantSuggestions.id, input.suggestionId),
        eq(assistantSuggestions.organizationId, orgId)
      )
    )
    .limit(1);
  if (!row) return { ok: false as const, error: "Sugerencia no encontrada" };

  const applied = applySuggestionDecision({
    status: row.status,
    decision: input.decision,
    suggestedBody: row.suggestedBody,
    editedBody: input.editedBody,
  });

  await db
    .update(assistantSuggestions)
    .set({
      status: applied.status,
      finalBody: applied.finalBody,
      decidedById: userId,
      decidedAt: new Date(),
    })
    .where(eq(assistantSuggestions.id, row.id));

  await logActivity(db, {
    organizationId: orgId,
    type: "assistant_suggestion_decision",
    description: `Sugerencia ${applied.status}`,
    actorUserId: userId,
    metadata: applied.audit,
  });

  revalidatePath("/admin/inbox");
  revalidatePath("/admin/assistant/pending");
  return { ok: true as const, finalBody: applied.finalBody };
}

export async function simulateAssistantAction(input: {
  messageType: AssistantMessageType;
  text?: string;
  session?: SimulationSessionState;
}) {
  const session = await requireAuth();
  if (!canManageAssistant(session.role)) {
    return { ok: false as const, error: "Sin permiso" };
  }
  if (!isDbConfigured()) return { ok: false as const, error: "DB no configurada" };

  const validated = validateSimulationActionInput(input);
  if (!validated.ok) {
    return { ok: false as const, error: validated.error };
  }

  // Organization isolation: always from authenticated CRM session — never from client.
  const orgId = await getDefaultOrganizationId();

  const result = await runAssistantSimulation(db, {
    organizationId: orgId,
    messageType: validated.value.messageType,
    text: validated.value.text,
    session: validated.value.session,
    persistRun: true,
  });

  return { ok: true as const, result };
}
