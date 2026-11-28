"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { contacts, conversations, leads, notes } from "@/db/schema";
import {
  canAssignLead,
  canReplyConversation,
  canReturnConversationToAI,
  canViewConversation,
  canViewLead,
} from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { transitionLeadStage } from "@/services/pipeline";
import { logActivity } from "@/services/activities";
import {
  LeadClassificationError,
  setLeadCommercialClassification,
} from "@/services/lead-classification";
import {
  returnConversationToAI,
  takeConversationHuman,
} from "@/services/ai-assistant";
import { assertCanAccessLead, assignLead } from "@/services/ownership";
import { getWhatsAppClient } from "@/integrations/whatsapp";
import {
  isTemplateKey,
  type WhatsAppTemplateKey,
} from "@/integrations/whatsapp/templates";
import { rateLimit } from "@/lib/rate-limit";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";
import {
  sendInboxTemplate,
  startLeadWhatsAppContact,
} from "@/services/whatsapp-contact-template";
import { buildInboxConversationUrl } from "@/services/whatsapp-conversation";
import {
  insertPendingOutbound,
  sendAndSettleOutbound,
  takeOverForAgent,
} from "@/services/inbox-outbound";
import { retryOutboundMessage } from "@/services/inbox-retry";
import type {
  CommercialClassification,
  LeadStage,
  LostReason,
  NoLeadReason,
  TaskType,
} from "@/types";

async function loadConversationAccess(
  conversationId: string,
  orgId: string
) {
  return db.query.conversations.findFirst({
    where: and(
      eq(conversations.id, conversationId),
      eq(conversations.organizationId, orgId)
    ),
    with: {
      contact: true,
      lead: {
        columns: {
          id: true,
          assignedToId: true,
          stage: true,
          commercialClassification: true,
        },
      },
    },
  });
}

export async function changeStage(input: {
  leadId: string;
  toStage: LeadStage;
  lostReason?: LostReason;
  lostComment?: string;
  enrollmentDate?: string;
}) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    await assertCanAccessLead(db, {
      session,
      dbUserId: userId,
      orgId,
      leadId: input.leadId,
    });

    await transitionLeadStage(db, {
      leadId: input.leadId,
      orgId,
      toStage: input.toStage,
      userId,
      lostReason: input.lostReason,
      lostComment: input.lostComment,
      enrollmentDate: input.enrollmentDate,
    });

    revalidatePath("/admin/pipeline");
    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${input.leadId}`);
    revalidatePath("/admin/inbox");
    revalidatePath("/admin");

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al cambiar etapa";
    if (msg === "FORBIDDEN_LEAD") {
      return { ok: false, error: "No tenés acceso a este lead" };
    }
    return { ok: false, error: msg };
  }
}

export async function classifyLeadCommercial(input: {
  leadId: string;
  classification: CommercialClassification;
  reason?: NoLeadReason;
  comment?: string;
}) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    await assertCanAccessLead(db, {
      session,
      dbUserId: userId,
      orgId,
      leadId: input.leadId,
    });

    await setLeadCommercialClassification(db, {
      orgId,
      leadId: input.leadId,
      classification: input.classification,
      reason: input.reason,
      comment: input.comment,
      actorUserId: userId,
    });

    revalidatePath("/admin/inbox");
    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${input.leadId}`);
    revalidatePath("/admin/pipeline");
    revalidatePath("/admin");

    return { ok: true };
  } catch (err) {
    if (err instanceof LeadClassificationError) {
      return { ok: false, error: err.message, code: err.code };
    }
    const msg =
      err instanceof Error ? err.message : "Error al clasificar el lead";
    if (msg === "FORBIDDEN_LEAD") {
      return { ok: false, error: "No tenés acceso a este lead" };
    }
    return { ok: false, error: msg };
  }
}

export async function createTask(input: {
  leadId: string;
  title: string;
  dueAt?: string;
  type?: TaskType;
}) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const due = input.dueAt ? new Date(input.dueAt) : new Date();
    const dueDate = due.toISOString().slice(0, 10);
    const dueTime = due.toISOString().slice(11, 16);

    const { createManualTask } = await import("@/services/tasks");
    await createManualTask(db, {
      session,
      dbUserId: userId,
      orgId,
      title: input.title,
      leadId: input.leadId,
      assignedToId: userId,
      dueDate,
      dueTime,
      type: input.type,
    });

    revalidatePath(`/admin/leads/${input.leadId}`);
    revalidatePath("/admin/tasks");
    revalidatePath("/admin/inbox");

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al crear tarea";
    if (msg === "FORBIDDEN_LEAD") {
      return { ok: false, error: "No tenés acceso a este lead" };
    }
    return { ok: false, error: msg };
  }
}

export async function addNote(input: { leadId: string; body: string }) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  const body = input.body.trim();
  if (!body) {
    return { ok: false, error: "La nota no puede estar vacía" };
  }

  try {
    await assertCanAccessLead(db, {
      session,
      dbUserId: userId,
      orgId,
      leadId: input.leadId,
    });

    await db.insert(notes).values({
      organizationId: orgId,
      leadId: input.leadId,
      authorId: userId,
      body,
    });

    await logActivity(db, {
      organizationId: orgId,
      leadId: input.leadId,
      actorUserId: userId,
      type: "note_created",
      description: "Nota agregada",
    });

    revalidatePath(`/admin/leads/${input.leadId}`);

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al agregar nota";
    if (msg === "FORBIDDEN_LEAD") {
      return { ok: false, error: "No tenés acceso a este lead" };
    }
    return { ok: false, error: msg };
  }
}

export async function takeConversation(conversationId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  if (!userId) {
    return { ok: false, error: "Usuario no encontrado en DB. Ejecutá el seed." };
  }

  try {
    const conversation = await loadConversationAccess(conversationId, orgId);
    if (!conversation) {
      return { ok: false, error: "Conversación no encontrada" };
    }

    const leadAssigned = conversation.lead?.assignedToId ?? null;
    if (
      !canReplyConversation(session, { leadAssignedToId: leadAssigned }, userId)
    ) {
      return { ok: false, error: "No tenés acceso a esta conversación" };
    }

    await takeConversationHuman(db, conversationId, userId);
    revalidatePath("/admin/inbox");
    revalidatePath("/admin/leads");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Error al tomar conversación",
    };
  }
}

export async function returnToAI(conversationId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const conversation = await loadConversationAccess(conversationId, orgId);
    if (
      !conversation ||
      !canViewConversation(
        session,
        { leadAssignedToId: conversation.lead?.assignedToId ?? null },
        userId
      )
    ) {
      return { ok: false, error: "No tenés acceso a esta conversación" };
    }

    if (
      !canReturnConversationToAI(
        session,
        { leadAssignedToId: conversation.lead?.assignedToId ?? null },
        userId
      )
    ) {
      return { ok: false, error: "Solo podés reactivar IA en tus leads" };
    }

    await returnConversationToAI(db, conversationId, userId);
    revalidatePath("/admin/inbox");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Error al devolver a IA",
    };
  }
}

export async function markConversationRead(conversationId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) return { ok: false };

  try {
    const conversation = await loadConversationAccess(conversationId, orgId);
    if (
      !conversation ||
      !canViewConversation(
        session,
        { leadAssignedToId: conversation.lead?.assignedToId ?? null },
        userId
      )
    ) {
      return { ok: false, error: "FORBIDDEN" };
    }

    await db
      .update(conversations)
      .set({ unreadCount: 0, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));

    revalidatePath("/admin/inbox");
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function assignInboxLead(input: {
  leadId: string;
  assigneeUserId: string | null;
}) {
  const session = await requireAuth();
  if (!canAssignLead(session.role)) {
    return { ok: false, error: "No tenés permiso para asignar" };
  }
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  const orgId = await getDefaultOrganizationId();
  const actorUserId = await resolveDbUserId(session);

  try {
    await assignLead({
      db,
      orgId,
      leadId: input.leadId,
      newAssigneeUserId: input.assigneeUserId,
      actorUserId,
      actorRole: session.role,
      actorName: session.fullName,
    });
    revalidatePath("/admin/inbox");
    revalidatePath("/admin/leads");
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al asignar";
    if (message === "ASSIGNEE_NOT_FOUND") {
      return { ok: false, error: "Vendedor inactivo o no encontrado" };
    }
    return { ok: false, error: message };
  }
}

/** Free-text reply inside the 24h window. Templates go through sendInboxTemplateMessage. */
export async function sendInboxMessage(input: {
  conversationId: string;
  body: string;
}) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);
  const body = input.body.trim();

  if (!body) return { ok: false, error: "Mensaje vacío" };
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  const rl = rateLimit(`wa-send:${userId ?? session.id}`, 60, 60_000);
  if (!rl.ok) {
    return { ok: false, error: "Demasiados envíos. Esperá un momento." };
  }

  try {
    const conversation = await loadConversationAccess(
      input.conversationId,
      orgId
    );

    if (
      !conversation?.contact ||
      !canReplyConversation(
        session,
        { leadAssignedToId: conversation.lead?.assignedToId ?? null },
        userId
      )
    ) {
      return { ok: false, error: "No tenés acceso a esta conversación" };
    }

    const wa = getWhatsAppClient();
    const inSession = isWithinWhatsAppSession(
      conversation.lastCustomerMessageAt
    );
    if (!inSession && wa.mode === "live") {
      return {
        ok: false,
        error:
          "Fuera de la ventana de 24h de WhatsApp. Usá una plantilla aprobada o esperá un mensaje del cliente.",
        code: "OUTSIDE_SESSION" as const,
      };
    }

    await takeOverForAgent(db, { orgId, conversation, userId });

    const pendingMsg = await insertPendingOutbound(db, {
      orgId,
      conversationId: input.conversationId,
      userId,
      body,
      templateName: null,
    });

    const settled = await sendAndSettleOutbound(db, {
      orgId,
      conversation,
      userId,
      messageId: pendingMsg.id,
      body,
      template: null,
      wa,
    });

    revalidatePath("/admin/inbox");
    if (settled.failed) {
      return {
        ok: false,
        error: settled.error ?? "WhatsApp rechazó el mensaje",
        messageId: pendingMsg.id,
      };
    }
    return { ok: true, messageId: pendingMsg.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Error al enviar",
    };
  }
}

export async function retryInboxMessage(messageId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const result = await retryOutboundMessage(db, {
      session,
      dbUserId: userId,
      orgId,
      messageId,
      wa: getWhatsAppClient(),
    });
    revalidatePath("/admin/inbox");
    return result.ok
      ? { ok: true, simulated: result.simulated }
      : { ok: false, error: result.error };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Error al reintentar",
    };
  }
}

/** Lead Detail: open Inbox or send approved contact template when outside 24h. */
export async function contactLeadViaWhatsApp(leadId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false as const, error: "Base de datos no configurada" };
  }

  const rl = rateLimit(`wa-tpl:${userId ?? session.id}`, 20, 60_000);
  if (!rl.ok) {
    return { ok: false as const, error: "Demasiados envíos. Esperá un momento." };
  }

  const [row] = await db
    .select({
      leadId: leads.id,
      assignedToId: leads.assignedToId,
      contactId: leads.contactId,
      commercialClassification: leads.commercialClassification,
      phone: contacts.phone,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .where(and(eq(leads.id, leadId), eq(leads.organizationId, orgId)))
    .limit(1);

  if (!row || !canViewLead(session, row, userId)) {
    return { ok: false as const, error: "No tenés acceso a este lead" };
  }

  const result = await startLeadWhatsAppContact(db, {
    orgId,
    leadId: row.leadId,
    contactId: row.contactId,
    phone: row.phone,
    firstName: row.firstName,
    lastName: row.lastName,
    commercialClassification: row.commercialClassification,
    actorUserId: userId,
  });

  if (!result.ok) {
    return { ok: false as const, error: result.error, code: result.code };
  }

  revalidatePath("/admin/inbox");
  revalidatePath(`/admin/leads/${leadId}`);
  return {
    ok: true as const,
    mode: result.mode,
    conversationId: result.conversationId,
    inboxUrl: buildInboxConversationUrl(result.conversationId),
    alreadySent: result.mode === "template_sent" ? result.alreadySent : undefined,
  };
}

/** Inbox: send one approved template (primer contacto, cotización, documentación, seguimiento). */
export async function sendInboxTemplateMessage(conversationId: string, key: WhatsAppTemplateKey) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const userId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    return { ok: false as const, error: "Base de datos no configurada" };
  }

  const rl = rateLimit(`wa-tpl:${userId ?? session.id}`, 20, 60_000);
  if (!rl.ok) {
    return { ok: false as const, error: "Demasiados envíos. Esperá un momento." };
  }

  if (!isTemplateKey(key)) {
    return { ok: false as const, error: "Plantilla desconocida" };
  }

  const conversation = await loadConversationAccess(conversationId, orgId);
  if (
    !conversation?.contact ||
    !canReplyConversation(
      session,
      { leadAssignedToId: conversation.lead?.assignedToId ?? null },
      userId
    )
  ) {
    return { ok: false as const, error: "No tenés acceso a esta conversación" };
  }

  const result = await sendInboxTemplate(db, {
    key,
    orgId,
    conversationId,
    leadId: conversation.leadId,
    contactId: conversation.contactId,
    phone: conversation.contact.phone,
    firstName: conversation.contact.firstName,
    lastName: conversation.contact.lastName,
    commercialClassification:
      conversation.lead?.commercialClassification ?? null,
    actorUserId: userId,
  });

  if (!result.ok) {
    return { ok: false as const, error: result.error, code: result.code };
  }

  revalidatePath("/admin/inbox");
  return {
    ok: true as const,
    mode: result.mode,
    conversationId: result.conversationId,
    alreadySent: result.mode === "template_sent" ? result.alreadySent : undefined,
  };
}
