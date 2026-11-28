/**
 * Integration tests: ensure WhatsApp conversation from lead detail.
 * Skips when DATABASE_URL is not configured.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "@/db";
import {
  contacts,
  conversations,
  leads,
  organizations,
} from "@/db/schema";
import { env } from "@/lib/env";
import {
  ensureWhatsAppConversationForLead,
  isValidWhatsAppPhone,
} from "@/services/whatsapp-conversation";

const run = isDbConfigured();

describe.runIf(run)("ensureWhatsAppConversationForLead", () => {
  const phone = `54911${String(Date.now()).slice(-8)}`;
  let orgId = "";
  let contactId = "";
  let leadId = "";
  let conversationId = "";

  it("creates conversation for lead without prior WhatsApp thread", async () => {
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG))
      .limit(1);
    expect(org).toBeTruthy();
    orgId = org!.id;

    const [contact] = await db
      .insert(contacts)
      .values({
        organizationId: orgId,
        phone,
        firstName: "Lead",
        lastName: `WA_${nanoid(4)}`,
      })
      .returning();
    contactId = contact.id;

    const [lead] = await db
      .insert(leads)
      .values({
        organizationId: orgId,
        contactId,
        stage: "NEW",
        source: "WEB_FORM",
      })
      .returning();
    leadId = lead.id;

    const result = await ensureWhatsAppConversationForLead(db, {
      orgId,
      leadId,
      contactId,
      phone,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created).toBe(true);
    conversationId = result.conversationId;

    const conv = await db.query.conversations.findFirst({
      where: eq(conversations.id, conversationId),
    });
    expect(conv?.contactId).toBe(contactId);
    expect(conv?.leadId).toBe(leadId);
    expect(conv?.lastCustomerMessageAt).toBeNull();
    expect(conv?.mode).toBe("HUMAN_ACTIVE");
  });

  it("reuses existing conversation and does not duplicate", async () => {
    const first = await ensureWhatsAppConversationForLead(db, {
      orgId,
      leadId,
      contactId,
      phone,
    });
    const second = await ensureWhatsAppConversationForLead(db, {
      orgId,
      leadId,
      contactId,
      phone,
    });

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.conversationId).toBe(second.conversationId);
    expect(second.created).toBe(false);

    const rows = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.organizationId, orgId),
          eq(conversations.contactId, contactId)
        )
      );
    expect(rows).toHaveLength(1);
  });

  it("rejects invalid phone without creating a conversation", async () => {
    const before = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId));

    const result = await ensureWhatsAppConversationForLead(db, {
      orgId,
      leadId,
      contactId,
      phone: "12",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("INVALID_PHONE");
    expect(isValidWhatsAppPhone("12")).toBe(false);

    const after = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId));
    expect(after).toHaveLength(before.length);
  });

  afterAll(async () => {
    if (!orgId) return;
    try {
      if (conversationId) {
        await db
          .delete(conversations)
          .where(eq(conversations.id, conversationId));
      }
      if (leadId) await db.delete(leads).where(eq(leads.id, leadId));
      if (contactId) await db.delete(contacts).where(eq(contacts.id, contactId));
    } catch {
      /* best-effort cleanup */
    }
  });
});
