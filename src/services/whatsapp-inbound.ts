import { and, desc, eq } from "drizzle-orm";

import type { Database } from "@/db";
import {
  contacts,
  conversations,
  leads,
  messages,
} from "@/db/schema";
import { inboundBodyPlaceholder } from "@/integrations/whatsapp/parse-cloud-payload";
import type { WhatsAppInboundMessage } from "@/integrations/whatsapp/types";
import { selectInboundLead } from "@/features/opportunities/domain";
import { logger } from "@/lib/logger";
import { normalizePhone } from "@/lib/utils";
import { logActivity } from "@/services/activities";
import { processInboundForAI } from "@/services/ai-assistant";
import { enqueueAssistantInboundJob } from "@/services/assistant-jobs";
import { env } from "@/lib/env";

export type ProcessInboundResult = {
  processed: number;
  duplicates: number;
  createdLeads: number;
  createdContacts: number;
  createdConversations: number;
  statusesUpdated: number;
};

const STATUS_RANK: Record<string, number> = {
  PENDING: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 4,
};

function mapStatus(
  status: WhatsAppInboundMessage["status"]
): "SENT" | "DELIVERED" | "READ" | "FAILED" {
  if (status === "read") return "READ";
  if (status === "delivered") return "DELIVERED";
  if (status === "failed") return "FAILED";
  return "SENT";
}

function parseWhatsAppTimestamp(ts: string | undefined, fallback: Date): Date {
  if (!ts) return fallback;
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  // Meta sends unix seconds
  const ms = n < 1e12 ? n * 1000 : n;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function splitProfileName(name: string): {
  firstName: string;
  lastName: string | null;
} {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: name, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

/**
 * Process parsed WhatsApp Cloud API inbound events.
 * Idempotent on waMessageId. Creates Contact + Lead (unassigned) when needed.
 * Only an open opportunity is reused (`selectInboundLead`): NO_LEAD, LOST and
 * WON rows are never revived; the conversation (one per contact) follows
 * the selected opportunity.
 */
export async function processWhatsAppInbound(
  db: Database,
  orgId: string,
  inbound: WhatsAppInboundMessage[]
): Promise<ProcessInboundResult> {
  const result: ProcessInboundResult = {
    processed: 0,
    duplicates: 0,
    createdLeads: 0,
    createdContacts: 0,
    createdConversations: 0,
    statusesUpdated: 0,
  };

  for (const msg of inbound) {
    // Status-only updates (delivery receipts)
    if (msg.status) {
      const updated = await applyStatusUpdate(db, msg);
      if (updated) result.statusesUpdated += 1;
      result.processed += 1;
      continue;
    }

    if (msg.waMessageId) {
      const existing = await db.query.messages.findFirst({
        where: eq(messages.waMessageId, msg.waMessageId),
        columns: { id: true },
      });
      if (existing) {
        result.duplicates += 1;
        logger.info("whatsapp.message.duplicate", {
          providerMessageId: msg.waMessageId,
        });
        continue;
      }
    }

    const phone = normalizePhone(msg.from);
    const now = new Date();
    const eventAt = parseWhatsAppTimestamp(msg.timestamp, now);
    const body = inboundBodyPlaceholder(msg.type, msg.text);

    let contact = await db.query.contacts.findFirst({
      where: and(
        eq(contacts.organizationId, orgId),
        eq(contacts.phone, phone)
      ),
    });

    if (!contact) {
      const names = msg.profileName
        ? splitProfileName(msg.profileName)
        : { firstName: null as string | null, lastName: null as string | null };
      const [created] = await db
        .insert(contacts)
        .values({
          organizationId: orgId,
          phone,
          whatsappId: msg.from,
          firstName: names.firstName,
          lastName: names.lastName,
          isProvisional: true,
        })
        .returning();
      contact = created;
      result.createdContacts += 1;
    } else {
      const patch: {
        whatsappId?: string;
        firstName?: string;
        lastName?: string | null;
        updatedAt: Date;
      } = { updatedAt: now };
      if (!contact.whatsappId) patch.whatsappId = msg.from;
      if (
        msg.profileName &&
        contact.isProvisional &&
        !contact.firstName
      ) {
        const names = splitProfileName(msg.profileName);
        patch.firstName = names.firstName;
        patch.lastName = names.lastName;
      }
      if (Object.keys(patch).length > 1) {
        await db
          .update(contacts)
          .set(patch)
          .where(eq(contacts.id, contact.id));
      }
    }

    let conversation = await db.query.conversations.findFirst({
      where: and(
        eq(conversations.organizationId, orgId),
        eq(conversations.contactId, contact.id)
      ),
      orderBy: [desc(conversations.updatedAt)],
    });

    const leadCandidates = await db
      .select({
        id: leads.id,
        stage: leads.stage,
        commercialClassification: leads.commercialClassification,
        createdAt: leads.createdAt,
      })
      .from(leads)
      .where(
        and(eq(leads.organizationId, orgId), eq(leads.contactId, contact.id))
      )
      .orderBy(desc(leads.createdAt));

    const reusable = selectInboundLead(
      leadCandidates,
      conversation?.leadId ?? null
    );

    let lead: { id: string };
    if (!reusable) {
      const [createdLead] = await db
        .insert(leads)
        .values({
          organizationId: orgId,
          contactId: contact.id,
          assignedToId: null,
          stage: "NEW",
          source: "WHATSAPP",
          commercialClassification: "LEAD",
          lastContactAt: eventAt,
        })
        .returning({ id: leads.id });
      lead = createdLead;
      result.createdLeads += 1;

      await logActivity(db, {
        organizationId: orgId,
        leadId: lead.id,
        contactId: contact.id,
        type: "lead_created",
        description: "Lead creado desde WhatsApp",
        metadata: {
          source: "WHATSAPP",
          phone,
          previous_lead_count: leadCandidates.length,
        },
      });
    } else {
      lead = { id: reusable.id };
      await db
        .update(leads)
        .set({ lastContactAt: eventAt, updatedAt: now })
        .where(eq(leads.id, lead.id));
    }

    const preview = (body ?? "[media]").slice(0, 120);

    if (!conversation) {
      const [createdConv] = await db
        .insert(conversations)
        .values({
          organizationId: orgId,
          contactId: contact.id,
          leadId: lead.id,
          mode: "AI_ACTIVE",
          lastMessageAt: eventAt,
          lastCustomerMessageAt: eventAt,
          lastMessagePreview: preview,
          unreadCount: 1,
          needsHuman:
            msg.type === "button" ||
            msg.type === "interactive" ||
            msg.type === "image" ||
            msg.type === "sticker" ||
            msg.type === "document" ||
            msg.type === "audio" ||
            msg.type === "video",
        })
        .returning();
      conversation = createdConv;
      result.createdConversations += 1;

      await logActivity(db, {
        organizationId: orgId,
        leadId: lead.id,
        contactId: contact.id,
        type: "conversation_started",
        description: "Conversación WhatsApp iniciada",
      });
    } else {
      await db
        .update(conversations)
        .set({
          lastMessageAt: eventAt,
          lastCustomerMessageAt: eventAt,
          lastMessagePreview: preview,
          unreadCount: (conversation.unreadCount ?? 0) + 1,
          updatedAt: now,
          leadId: lead.id,
          // Quick-reply / button taps need human attention
          needsHuman:
            msg.type === "button" ||
            msg.type === "interactive" ||
            msg.type === "image" ||
            msg.type === "sticker" ||
            msg.type === "document" ||
            msg.type === "audio" ||
            msg.type === "video"
              ? true
              : conversation.needsHuman,
        })
        .where(eq(conversations.id, conversation.id));
    }

    const metadata: Record<string, unknown> = {
      type: msg.type,
      phoneNumberId: msg.phoneNumberId ?? null,
    };
    if (msg.mediaId) metadata.mediaId = msg.mediaId;

    try {
      await db.insert(messages).values({
        organizationId: orgId,
        conversationId: conversation.id,
        direction: "INBOUND",
        senderType: "CONTACT",
        body,
        mediaType: msg.type !== "text" ? msg.type : null,
        waMessageId: msg.waMessageId || null,
        status: "DELIVERED",
        metadata,
        createdAt: eventAt,
      });
    } catch (e) {
      const err = e as { code?: string };
      if (err.code === "23505") {
        result.duplicates += 1;
        logger.info("whatsapp.message.duplicate", {
          providerMessageId: msg.waMessageId,
        });
        continue;
      }
      throw e;
    }

    logger.info("whatsapp.message.inbound", {
      providerMessageId: msg.waMessageId,
      conversationId: conversation.id,
      contactId: contact.id,
      leadId: lead.id,
      type: msg.type,
    });

    await logActivity(db, {
      organizationId: orgId,
      leadId: lead.id,
      contactId: contact.id,
      type: "message_received",
      description: (body ?? "Mensaje multimedia").slice(0, 200),
    });

    try {
      // Production (ASSISTANT_QUEUE_ONLY): durable queue + Plesk worker only.
      // Dev/default: inline process so WhatsApp keeps working without a worker.
      if (env.ASSISTANT_QUEUE_ONLY) {
        await enqueueAssistantInboundJob(db, {
          organizationId: orgId,
          conversationId: conversation.id,
          contactId: contact.id,
          leadId: lead.id,
          inboundText: body ?? "",
          messageType: msg.type,
          mediaId: msg.mediaId ?? null,
        });
      } else {
        await processInboundForAI(db, {
          organizationId: orgId,
          conversationId: conversation.id,
          contactId: contact.id,
          leadId: lead.id,
          inboundText: body ?? "",
          messageType: msg.type,
          mediaId: msg.mediaId ?? null,
        });
      }
    } catch (e) {
      logger.error("whatsapp.ai_failed", { error: String(e) });
    }

    result.processed += 1;
  }

  return result;
}

async function applyStatusUpdate(
  db: Database,
  msg: WhatsAppInboundMessage
): Promise<boolean> {
  if (!msg.waMessageId || !msg.status) return false;

  const existing = await db.query.messages.findFirst({
    where: eq(messages.waMessageId, msg.waMessageId),
    columns: { id: true, status: true, metadata: true },
  });
  if (!existing) return false;

  const next = mapStatus(msg.status);
  const currentRank = STATUS_RANK[existing.status] ?? 0;
  const nextRank = STATUS_RANK[next] ?? 0;

  // Idempotent / monotonic: never downgrade (READ → SENT), except FAILED always applies.
  if (next !== "FAILED" && nextRank < currentRank) {
    return false;
  }
  if (existing.status === next && next !== "FAILED") {
    return false;
  }

  const meta: Record<string, unknown> = {
    ...(existing.metadata ?? {}),
  };
  if (msg.statusErrors?.length) {
    meta.providerErrors = msg.statusErrors.map((e) => ({
      code: e.code,
      title: e.title,
      message: e.message?.slice(0, 200),
    }));
  }

  await db
    .update(messages)
    .set({
      status: next,
      metadata: meta,
    })
    .where(eq(messages.id, existing.id));

  logger.info("whatsapp.status.updated", {
    providerMessageId: msg.waMessageId,
    status: next,
  });
  return true;
}

/** 24h customer care window from last inbound. */
export function isWithinWhatsAppSession(
  lastCustomerMessageAt: Date | null | undefined,
  now = new Date()
): boolean {
  if (!lastCustomerMessageAt) return false;
  const ms = now.getTime() - lastCustomerMessageAt.getTime();
  return ms >= 0 && ms < 24 * 60 * 60 * 1000;
}

export type WhatsAppIntegrationStatus =
  | "NOT_CONFIGURED"
  | "CONNECTED"
  | "ERROR"
  | "MOCK";

export function resolveWhatsAppIntegrationStatus(input: {
  mode: "mock" | "live";
  phoneNumberId?: string;
  accessToken?: string;
  appSecret?: string;
}): { status: WhatsAppIntegrationStatus; detail: string } {
  if (input.mode !== "live") {
    return {
      status: "MOCK",
      detail: "Modo mock — mensajes no salen a Meta",
    };
  }
  if (!input.phoneNumberId || !input.accessToken) {
    return {
      status: "NOT_CONFIGURED",
      detail: "Faltan WHATSAPP_PHONE_NUMBER_ID o WHATSAPP_ACCESS_TOKEN",
    };
  }
  if (!input.appSecret) {
    return {
      status: "ERROR",
      detail: "META_APP_SECRET requerido en modo live",
    };
  }
  return { status: "CONNECTED", detail: "Cloud API configurada" };
}
