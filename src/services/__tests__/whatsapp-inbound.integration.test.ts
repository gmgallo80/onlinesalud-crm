/**
 * Integration tests against real Postgres when DATABASE_URL is set.
 * Skip otherwise so CI without DB still passes unit suite.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "@/db";
import {
  contacts,
  conversations,
  leads,
  messages,
  organizations,
} from "@/db/schema";
import { env } from "@/lib/env";
import { processWhatsAppInbound } from "@/services/whatsapp-inbound";

const run = isDbConfigured();

describe.runIf(run)("WhatsApp inbound integration", () => {
  // Unique per run — avoid collisions with parallel classification tests
  const phone = `54911${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  const waId = `wamid.int_${nanoid(12)}`;
  let orgId = "";
  let contactId = "";
  let leadId = "";
  let conversationId = "";
  let messageId = "";

  it("unknown phone creates Contact + Lead UNASSIGNED + Conversation + Message", async () => {
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG))
      .limit(1);
    expect(org).toBeTruthy();
    orgId = org!.id;

    const result = await processWhatsAppInbound(db, orgId, [
      {
        waMessageId: waId,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Hola quiero tasar mi departamento",
      },
    ]);

    expect(result.processed).toBe(1);
    expect(result.createdContacts).toBe(1);
    expect(result.createdLeads).toBe(1);
    expect(result.createdConversations).toBe(1);

    const contact = await db.query.contacts.findFirst({
      where: and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)),
    });
    expect(contact).toBeTruthy();
    contactId = contact!.id;

    const lead = await db.query.leads.findFirst({
      where: and(eq(leads.organizationId, orgId), eq(leads.contactId, contactId)),
    });
    expect(lead).toBeTruthy();
    expect(lead!.assignedToId).toBeNull();
    expect(lead!.source).toBe("WHATSAPP");
    leadId = lead!.id;

    const conv = await db.query.conversations.findFirst({
      where: and(
        eq(conversations.organizationId, orgId),
        eq(conversations.contactId, contactId)
      ),
    });
    expect(conv).toBeTruthy();
    expect(conv!.lastCustomerMessageAt).toBeTruthy();
    expect(conv!.lastMessageAt).toBeTruthy();
    expect(conv!.lastMessagePreview).toContain("tasar");
    conversationId = conv!.id;

    const msg = await db.query.messages.findFirst({
      where: eq(messages.waMessageId, waId),
    });
    expect(msg).toBeTruthy();
    expect(msg!.direction).toBe("INBOUND");
    expect(msg!.senderType).toBe("CONTACT");
    expect(msg!.body).toContain("tasar");
    messageId = msg!.id;
  });

  it("duplicate webhook does not duplicate Message", async () => {
    const result = await processWhatsAppInbound(db, orgId, [
      {
        waMessageId: waId,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Hola quiero tasar mi departamento",
      },
    ]);
    expect(result.duplicates).toBe(1);
    expect(result.processed).toBe(0);

    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.waMessageId, waId));
    expect(msgs).toHaveLength(1);
    expect(msgs[0].id).toBe(messageId);
  });

  it("existing phone reuses Contact and preserves ownership", async () => {
    // Assign lead to a fake assignee id only if we set assigned — skip assign,
    // just verify second inbound reuses contact
    const result = await processWhatsAppInbound(db, orgId, [
      {
        waMessageId: `wamid.int_${nanoid(12)}`,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Segundo mensaje",
      },
    ]);
    expect(result.createdContacts).toBe(0);
    expect(result.createdLeads).toBe(0);

    const contactsForPhone = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)));
    expect(contactsForPhone).toHaveLength(1);

    const lead = await db.query.leads.findFirst({
      where: eq(leads.id, leadId),
    });
    expect(lead!.assignedToId).toBeNull();
  });

  afterAll(async () => {
    if (!orgId) return;
    try {
      if (conversationId) {
        await db.delete(messages).where(eq(messages.conversationId, conversationId));
        await db.delete(conversations).where(eq(conversations.id, conversationId));
      }
      if (leadId) await db.delete(leads).where(eq(leads.id, leadId));
      if (contactId) await db.delete(contacts).where(eq(contacts.id, contactId));
    } catch {
      /* best-effort cleanup */
    }
  });
});
