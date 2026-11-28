import { and, desc, eq, gte } from "drizzle-orm";

import type { Database } from "@/db";
import { conversations, healthPlans, healthProviders, leads, messages } from "@/db/schema";
import { getWhatsAppClient } from "@/integrations/whatsapp";
import {
  buildTemplateComponents,
  previewTemplate,
  resolveTemplate,
  TEMPLATE_NOT_APPROVED,
  type TemplateValues,
  type WhatsAppTemplateKey,
} from "@/integrations/whatsapp/templates";
import { displayName } from "@/lib/utils";
import { formatMoneyArs } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { logActivity } from "@/services/activities";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";
import {
  ensureWhatsAppConversationForLead,
  isValidWhatsAppPhone,
} from "@/services/whatsapp-conversation";

const IDEMPOTENCY_WINDOW_MS = 60_000;

export type SendContactTemplateResult =
  | {
      ok: true;
      conversationId: string;
      messageId: string;
      alreadySent?: boolean;
      mode: "template_sent";
    }
  | {
      ok: true;
      conversationId: string;
      mode: "session_open";
    }
  | {
      ok: false;
      error: string;
      code?:
        | "INVALID_PHONE"
        | "NO_LEAD"
        | "FORBIDDEN"
        | "OUTSIDE_SESSION_REQUIRED"
        | "SEND_FAILED"
        | "NOT_APPROVED"
        | "NOT_FOUND";
    };

/**
 * Start or continue WhatsApp contact for a lead.
 * - Session open → do not send template; return conversation for Inbox.
 * - Session closed → approved PRIMER_CONTACTO template (idempotent ~60s).
 * Does NOT set last_customer_message_at (template outbound does not open 24h window).
 */
export async function startLeadWhatsAppContact(
  db: Database,
  input: {
    orgId: string;
    leadId: string;
    contactId: string;
    phone: string;
    firstName: string | null;
    lastName: string | null;
    commercialClassification: "LEAD" | "NO_LEAD";
    actorUserId: string | null;
    forceTemplate?: boolean;
  }
): Promise<SendContactTemplateResult> {
  if (input.commercialClassification === "NO_LEAD") {
    return {
      ok: false,
      error: "Lead marcado como No Lead — no se inicia contacto comercial",
      code: "NO_LEAD",
    };
  }

  if (!isValidWhatsAppPhone(input.phone)) {
    return { ok: false, error: "Teléfono inválido", code: "INVALID_PHONE" };
  }

  const ensured = await ensureWhatsAppConversationForLead(db, {
    orgId: input.orgId,
    leadId: input.leadId,
    contactId: input.contactId,
    phone: input.phone,
  });
  if (!ensured.ok) {
    return { ok: false, error: "Teléfono inválido", code: "INVALID_PHONE" };
  }

  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, ensured.conversationId),
    columns: {
      id: true,
      lastCustomerMessageAt: true,
    },
  });
  if (!conversation) {
    return { ok: false, error: "Conversación no encontrada", code: "NOT_FOUND" };
  }

  const within = isWithinWhatsAppSession(conversation.lastCustomerMessageAt);
  if (within && !input.forceTemplate) {
    return {
      ok: true,
      conversationId: conversation.id,
      mode: "session_open",
    };
  }

  return sendLeadTemplate(db, {
    key: "PRIMER_CONTACTO",
    orgId: input.orgId,
    conversationId: conversation.id,
    leadId: input.leadId,
    contactId: input.contactId,
    phone: input.phone,
    firstName: input.firstName,
    lastName: input.lastName,
    actorUserId: input.actorUserId,
  });
}

/**
 * Inbox / lead detail: send one approved template. Works inside and outside
 * the 24h window (inside it is optional, but allowed: e.g. the quote).
 */
export async function sendInboxTemplate(
  db: Database,
  input: {
    orgId: string;
    conversationId: string;
    leadId: string | null;
    contactId: string;
    phone: string;
    firstName: string | null;
    lastName: string | null;
    commercialClassification: "LEAD" | "NO_LEAD" | null;
    actorUserId: string | null;
    key: WhatsAppTemplateKey;
  }
): Promise<SendContactTemplateResult> {
  if (input.commercialClassification === "NO_LEAD") {
    return {
      ok: false,
      error: "Lead marcado como No Lead",
      code: "NO_LEAD",
    };
  }

  const conversation = await db.query.conversations.findFirst({
    where: and(
      eq(conversations.id, input.conversationId),
      eq(conversations.organizationId, input.orgId)
    ),
    columns: { id: true, lastCustomerMessageAt: true },
  });
  if (!conversation) {
    return { ok: false, error: "Conversación no encontrada", code: "NOT_FOUND" };
  }

  return sendLeadTemplate(db, {
    key: input.key,
    orgId: input.orgId,
    conversationId: conversation.id,
    leadId: input.leadId,
    contactId: input.contactId,
    phone: input.phone,
    firstName: input.firstName,
    lastName: input.lastName,
    actorUserId: input.actorUserId,
  });
}

/** Values for the template variables, from the contact and the opportunity. */
export async function loadTemplateValues(
  db: Database,
  input: { orgId: string; leadId: string | null; firstName: string | null; lastName: string | null }
): Promise<TemplateValues> {
  const values: TemplateValues = { nombre: input.firstName?.trim() || displayName(input.firstName, input.lastName) };
  if (!input.leadId) return values;
  const [row] = await db
    .select({
      quotedAmount: leads.quotedAmount,
      provider: healthProviders.name,
      plan: healthPlans.name,
    })
    .from(leads)
    .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId))
    .leftJoin(healthPlans, eq(healthPlans.id, leads.quotedPlanId))
    .where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)))
    .limit(1);
  if (!row) return values;
  return {
    ...values,
    prepaga: row.provider,
    plan: row.plan,
    valor: row.quotedAmount != null ? formatMoneyArs(row.quotedAmount) : null,
  };
}

export async function sendLeadTemplate(
  db: Database,
  input: {
    key: WhatsAppTemplateKey;
    orgId: string;
    conversationId: string;
    leadId: string | null;
    contactId: string;
    phone: string;
    firstName: string | null;
    lastName: string | null;
    actorUserId: string | null;
  }
): Promise<SendContactTemplateResult> {
  const tpl = resolveTemplate(input.key);
  if (!tpl.approved) return { ok: false, error: TEMPLATE_NOT_APPROVED, code: "NOT_APPROVED" };
  const phone = normalizePhone(input.phone);
  const values = await loadTemplateValues(db, input);
  const bodyPreview = previewTemplate(input.key, values);
  const since = new Date(Date.now() - IDEMPOTENCY_WINDOW_MS);

  const recent = await db.query.messages.findFirst({
    where: and(
      eq(messages.conversationId, input.conversationId),
      eq(messages.isTemplate, true),
      eq(messages.templateName, tpl.name),
      gte(messages.createdAt, since)
    ),
    orderBy: [desc(messages.createdAt)],
    columns: { id: true, status: true, waMessageId: true },
  });

  if (
    recent &&
    recent.status !== "FAILED" &&
    (recent.status === "PENDING" ||
      recent.status === "SENT" ||
      recent.status === "DELIVERED" ||
      recent.status === "READ")
  ) {
    return {
      ok: true,
      conversationId: input.conversationId,
      messageId: recent.id,
      alreadySent: true,
      mode: "template_sent",
    };
  }

  const wa = getWhatsAppClient();
  const components = buildTemplateComponents(input.key, values);

  const [pendingMsg] = await db
    .insert(messages)
    .values({
      organizationId: input.orgId,
      conversationId: input.conversationId,
      direction: "OUTBOUND",
      senderType: "AGENT",
      senderUserId: input.actorUserId,
      body: bodyPreview,
      status: "PENDING",
      isTemplate: true,
      templateName: tpl.name,
      metadata: {
        template: tpl.name,
        languageCode: tpl.languageCode,
        templateKey: tpl.key,
        values,
      },
    })
    .returning();

  const sendResult = await wa.sendTemplate({
    to: phone,
    name: tpl.name,
    languageCode: tpl.languageCode,
    components,
  });

  const failed = sendResult.status === "failed";
  const sanitizedError = failed
    ? (sendResult.errorMessage ?? "Error de envío WhatsApp").slice(0, 200)
    : null;

  await db
    .update(messages)
    .set({
      waMessageId: sendResult.messageId || null,
      status: failed ? "FAILED" : "SENT",
      metadata: {
        template: tpl.name,
        languageCode: tpl.languageCode,
        templateKey: tpl.key,
        values,
        mode: wa.mode,
        ...(sanitizedError
          ? { error: sanitizedError, errorCode: sendResult.errorCode ?? null }
          : {}),
      },
    })
    .where(eq(messages.id, pendingMsg.id));

  // Update conversation preview — do NOT touch lastCustomerMessageAt
  await db
    .update(conversations)
    .set({
      lastMessageAt: new Date(),
      lastMessagePreview: bodyPreview.slice(0, 120),
      mode: "HUMAN_ACTIVE",
      ...(input.actorUserId ? { assignedToId: input.actorUserId } : {}),
      needsHuman: false,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, input.conversationId));

  if (input.leadId) {
    await db
      .update(leads)
      .set({ lastContactAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, input.leadId));
  }

  if (failed) {
    await logActivity(db, {
      organizationId: input.orgId,
      leadId: input.leadId,
      contactId: input.contactId,
      actorUserId: input.actorUserId,
      type: "message_failed",
      description: sanitizedError ?? "Template WhatsApp falló",
      metadata: { template: tpl.name, templateKey: tpl.key },
    });
    return {
      ok: false,
      error: sanitizedError ?? "WhatsApp rechazó el template",
      code: "SEND_FAILED",
    };
  }

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    contactId: input.contactId,
    actorUserId: input.actorUserId,
    type: "whatsapp_template_sent",
    description: `Plantilla «${tpl.label}» enviada`,
    metadata: {
      template: tpl.name,
      templateKey: tpl.key,
      conversationId: input.conversationId,
      messageId: pendingMsg.id,
      waMessageId: sendResult.messageId || null,
    },
  });

  return {
    ok: true,
    conversationId: input.conversationId,
    messageId: pendingMsg.id,
    mode: "template_sent",
  };
}
