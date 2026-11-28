import { and, desc, eq } from "drizzle-orm";

import type { Database } from "@/db";
import { conversations } from "@/db/schema";
import { normalizePhone } from "@/lib/utils";
import { logActivity } from "@/services/activities";

export type EnsureConversationResult =
  | { ok: true; conversationId: string; created: boolean }
  | { ok: false; error: "INVALID_PHONE" };

/**
 * AR WhatsApp destination after normalizePhone.
 * Rejects empty / too-short digit strings that would create junk conversations.
 */
export function isValidWhatsAppPhone(phone: string): boolean {
  const digits = normalizePhone(phone);
  return digits.length >= 10 && digits.length <= 15 && /^\d+$/.test(digits);
}

/**
 * Find or create the WhatsApp conversation for a lead's contact.
 * One conversation per contact (org-scoped); links leadId for commercial context.
 * Does NOT send messages or invent outbound history.
 */
export async function ensureWhatsAppConversationForLead(
  db: Database,
  input: {
    orgId: string;
    leadId: string;
    contactId: string;
    phone: string;
  }
): Promise<EnsureConversationResult> {
  if (!isValidWhatsAppPhone(input.phone)) {
    return { ok: false, error: "INVALID_PHONE" };
  }

  const existing = await db.query.conversations.findFirst({
    where: and(
      eq(conversations.organizationId, input.orgId),
      eq(conversations.contactId, input.contactId)
    ),
    orderBy: [desc(conversations.updatedAt)],
  });

  if (existing) {
    if (existing.leadId !== input.leadId) {
      await db
        .update(conversations)
        .set({
          leadId: input.leadId,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, existing.id));
    }
    return {
      ok: true,
      conversationId: existing.id,
      created: false,
    };
  }

  const now = new Date();
  const [created] = await db
    .insert(conversations)
    .values({
      organizationId: input.orgId,
      contactId: input.contactId,
      leadId: input.leadId,
      mode: "HUMAN_ACTIVE",
      lastMessageAt: null,
      lastCustomerMessageAt: null,
      lastMessagePreview: null,
      unreadCount: 0,
      updatedAt: now,
    })
    .returning();

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    contactId: input.contactId,
    type: "conversation_started",
    description: "Conversación WhatsApp preparada desde ficha de lead",
    metadata: { channel: "WHATSAPP", source: "lead_detail" },
  });

  return {
    ok: true,
    conversationId: created.id,
    created: true,
  };
}

export function buildInboxConversationUrl(
  conversationId: string,
  opts?: { filtro?: string; q?: string }
): string {
  const params = new URLSearchParams();
  params.set("conversation", conversationId);
  if (opts?.filtro && opts.filtro !== "all") {
    params.set("filtro", opts.filtro);
  }
  if (opts?.q?.trim()) {
    params.set("q", opts.q.trim());
  }
  return `/admin/inbox?${params.toString()}`;
}
