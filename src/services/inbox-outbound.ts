/**
 * Outbound circuit of the CRM chat (Conversaciones), shared by the composer
 * and property shares. Synchronous, no queue:
 *   takeover → message PENDING → WhatsApp API → SENT | FAILED → preview + activity.
 * SENT means the Cloud API accepted the message (status "sent"); "mocked"
 * comes from the mock client and is stored as SENT with metadata.mode=mock.
 * Later delivery/read/failed statuses arrive via webhook (applyStatusUpdate).
 */

import { eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import { conversations, messages } from "@/db/schema";
import type { WhatsAppClient, WhatsAppSendResult } from "@/integrations/whatsapp/types";
import { logger } from "@/lib/logger";
import { normalizePhone } from "@/lib/phone";
import { logActivity } from "@/services/activities";

export type OutboundConversation = {
  id: string;
  contactId: string;
  leadId: string | null;
  mode: string;
  contact: { phone: string };
};

export type OutboundTemplate = {
  name: string;
  languageCode: string;
  components: unknown[];
};

export function sanitizeSendError(result: WhatsAppSendResult): string | null {
  if (result.status !== "failed") return null;
  return (
    result.errorMessage ??
    (result.raw
      ? String(
          (result.raw as { error?: { message?: string } })?.error?.message ??
            "Error de envío WhatsApp"
        )
      : "Error de envío WhatsApp")
  ).slice(0, 200);
}

/** The agent answers: AI pauses and the conversation is assigned to them. */
export async function takeOverForAgent(
  db: DbClient,
  input: { orgId: string; conversation: OutboundConversation; userId: string | null }
): Promise<void> {
  const { conversation } = input;
  await db
    .update(conversations)
    .set({
      mode: "HUMAN_ACTIVE",
      assignedToId: input.userId,
      needsHuman: false,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversation.id));

  if (conversation.mode === "AI_ACTIVE") {
    await logActivity(db, {
      organizationId: input.orgId,
      leadId: conversation.leadId,
      contactId: conversation.contactId,
      actorUserId: input.userId,
      type: "human_takeover",
      description: "Agente envió mensaje — IA pausada",
    });
  }
}

export async function insertPendingOutbound(
  db: DbClient,
  input: {
    orgId: string;
    conversationId: string;
    userId: string | null;
    body: string;
    templateName?: string | null;
    metadata?: Record<string, unknown> | null;
  }
): Promise<{ id: string }> {
  const [row] = await db
    .insert(messages)
    .values({
      organizationId: input.orgId,
      conversationId: input.conversationId,
      direction: "OUTBOUND",
      senderType: "AGENT",
      senderUserId: input.userId,
      body: input.body,
      status: "PENDING",
      isTemplate: Boolean(input.templateName),
      templateName: input.templateName ?? null,
      ...(input.metadata ? { metadata: input.metadata } : {}),
    })
    .returning({ id: messages.id });
  return row;
}

export type SettledOutbound = {
  messageId: string;
  failed: boolean;
  error: string | null;
  waMessageId: string | null;
  /** True only when the WhatsApp Cloud API accepted the message (live client). */
  accepted: boolean;
  status: WhatsAppSendResult["status"];
};

/**
 * Calls WhatsApp for an already inserted PENDING message and stores the
 * outcome. Metadata is merged so callers' context (e.g. property_share) survives.
 */
export async function sendAndSettleOutbound(
  db: DbClient,
  input: {
    orgId: string;
    conversation: OutboundConversation;
    userId: string | null;
    messageId: string;
    body: string;
    template?: OutboundTemplate | null;
    wa: WhatsAppClient;
    metadata?: Record<string, unknown> | null;
    /** Merged only when WhatsApp accepted it, in the same write as SENT. */
    acceptedMetadata?: (waMessageId: string | null) => Record<string, unknown>;
  }
): Promise<SettledOutbound> {
  const { conversation, wa } = input;
  const phone = normalizePhone(conversation.contact.phone);
  const sendResult = input.template
    ? await wa.sendTemplate({
        to: phone,
        name: input.template.name,
        languageCode: input.template.languageCode,
        components: input.template.components,
      })
    : await wa.sendText({ to: phone, body: input.body });

  const failed = sendResult.status === "failed";
  const accepted = sendResult.status === "sent";
  const error = sanitizeSendError(sendResult);
  const waMessageId = sendResult.messageId || null;

  try {
    await db
      .update(messages)
      .set({
        waMessageId,
        status: failed ? "FAILED" : "SENT",
        metadata: {
          ...(input.metadata ?? {}),
          ...(accepted && input.acceptedMetadata ? input.acceptedMetadata(waMessageId) : {}),
          ...(error
            ? { error, errorCode: sendResult.errorCode ?? null, mode: wa.mode }
            : { mode: wa.mode }),
        },
      })
      .where(eq(messages.id, input.messageId));
  } catch (err) {
    // The provider already answered: the log is the only trace of its id.
    logger.error("inbox_outbound.settle_failed", {
      messageId: input.messageId,
      waMessageId,
      providerStatus: sendResult.status,
      error: err instanceof Error ? err.message.slice(0, 120) : "unknown",
    });
    throw err;
  }

  await db
    .update(conversations)
    .set({
      lastMessageAt: new Date(),
      lastMessagePreview: input.body.slice(0, 120),
      unreadCount: 0,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversation.id));

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: conversation.leadId,
    contactId: conversation.contactId,
    actorUserId: input.userId,
    type: failed ? "message_failed" : "message_sent",
    description: failed ? (error ?? "Envío fallido") : input.body.slice(0, 200),
  });

  return {
    messageId: input.messageId,
    failed,
    error,
    waMessageId,
    accepted,
    status: sendResult.status,
  };
}
