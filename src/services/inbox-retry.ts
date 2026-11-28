/**
 * Retry of a FAILED outbound chat message ("Reintentar" in Conversaciones).
 * The message is claimed atomically (FAILED → PENDING) so double clicks or
 * concurrent retries send it once. Metadata is merged, never replaced.
 * Templates are resent with the same variables stored on the message, and
 * only while the template is still approved.
 */

import { and, eq } from "drizzle-orm";

import type { Database } from "@/db";
import { conversations, messages } from "@/db/schema";
import {
  buildTemplateComponents,
  isTemplateKey,
  templateByName,
  type TemplateValues,
} from "@/integrations/whatsapp/templates";
import type { WhatsAppClient } from "@/integrations/whatsapp/types";
import { canReplyConversation } from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";
import { normalizePhone } from "@/lib/phone";
import { sanitizeSendError } from "@/services/inbox-outbound";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";

export type RetryOutboundResult =
  | { ok: true; simulated: boolean }
  | { ok: false; error: string };

const NOT_RETRYABLE = "Mensaje no reintentable";

function storedTemplateValues(metadata: unknown): TemplateValues {
  const values = (metadata as { values?: unknown } | null)?.values;
  if (!values || typeof values !== "object") return {};
  const out: TemplateValues = {};
  for (const [k, v] of Object.entries(values as Record<string, unknown>)) {
    if (typeof v === "string" && ["nombre", "prepaga", "plan", "valor"].includes(k)) {
      out[k as keyof TemplateValues] = v;
    }
  }
  return out;
}

export async function retryOutboundMessage(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    messageId: string;
    wa: WhatsAppClient;
    templateSource?: Record<string, string | undefined>;
  }
): Promise<RetryOutboundResult> {
  const msg = await db.query.messages.findFirst({
    where: and(eq(messages.id, input.messageId), eq(messages.organizationId, input.orgId)),
  });
  if (!msg || msg.status !== "FAILED" || !msg.body) return { ok: false, error: NOT_RETRYABLE };

  const conversation = await db.query.conversations.findFirst({
    where: and(
      eq(conversations.id, msg.conversationId),
      eq(conversations.organizationId, input.orgId)
    ),
    with: {
      contact: true,
      lead: { columns: { id: true, assignedToId: true } },
    },
  });
  if (
    !conversation?.contact ||
    !canReplyConversation(
      input.session,
      { leadAssignedToId: conversation.lead?.assignedToId ?? null },
      input.dbUserId
    )
  ) {
    return { ok: false, error: "No tenés acceso" };
  }

  const { wa } = input;
  const inSession = isWithinWhatsAppSession(conversation.lastCustomerMessageAt);
  if (!inSession && !msg.isTemplate && wa.mode === "live") {
    return { ok: false, error: "Fuera de ventana de 24h — se requiere plantilla" };
  }

  let template: { name: string; languageCode: string; components: unknown[] } | null = null;
  if (msg.isTemplate) {
    const tpl = msg.templateName ? templateByName(msg.templateName, input.templateSource) : null;
    const storedKey = (msg.metadata as { templateKey?: unknown } | null)?.templateKey;
    if (!tpl || !tpl.approved || (isTemplateKey(storedKey) && storedKey !== tpl.key)) {
      return {
        ok: false,
        error: "La plantilla de este mensaje ya no está configurada o aprobada. Enviá una plantilla nueva.",
      };
    }
    template = {
      name: tpl.name,
      languageCode: tpl.languageCode,
      components: buildTemplateComponents(tpl.key, storedTemplateValues(msg.metadata)),
    };
  }

  const claimed = await db
    .update(messages)
    .set({ status: "PENDING" })
    .where(and(eq(messages.id, msg.id), eq(messages.status, "FAILED")))
    .returning({ id: messages.id });
  if (claimed.length === 0) return { ok: false, error: NOT_RETRYABLE };

  const phone = normalizePhone(conversation.contact.phone);
  const sendResult = template
    ? await wa.sendTemplate({ to: phone, ...template })
    : await wa.sendText({ to: phone, body: msg.body });

  const failed = sendResult.status === "failed";
  const accepted = sendResult.status === "sent";
  const previous = { ...((msg.metadata as Record<string, unknown> | null) ?? {}) };
  delete previous.error;
  delete previous.errorCode;
  await db
    .update(messages)
    .set({
      waMessageId: sendResult.messageId || null,
      status: failed ? "FAILED" : "SENT",
      metadata: failed
        ? {
            ...previous,
            error: sanitizeSendError(sendResult) ?? "Error",
            errorCode: sendResult.errorCode ?? null,
          }
        : { ...previous, mode: wa.mode, retried: true },
    })
    .where(eq(messages.id, msg.id));

  if (failed) return { ok: false, error: "Reintento fallido" };
  return { ok: true, simulated: !accepted };
}
