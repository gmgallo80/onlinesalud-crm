/**
 * Integration: commercial classification LEAD ↔ NO_LEAD.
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
  messages,
  organizations,
} from "@/db/schema";
import { env } from "@/lib/env";
import { setLeadCommercialClassification } from "@/services/lead-classification";
import { processWhatsAppInbound } from "@/services/whatsapp-inbound";

const run = isDbConfigured();

describe.runIf(run)("lead commercial classification integration", () => {
  const phone = `54911${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  let orgId = "";
  let contactId = "";
  let leadId = "";
  let conversationId = "";

  it("WhatsApp unknown creates Lead with commercialClassification=LEAD", async () => {
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG))
      .limit(1);
    expect(org).toBeTruthy();
    orgId = org!.id;

    const result = await processWhatsAppInbound(db, orgId, [
      {
        waMessageId: `wamid.cls_${nanoid(10)}`,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Hola quiero vender",
      },
    ]);

    expect(result.createdLeads).toBe(1);
    expect(result.createdContacts).toBe(1);
    expect(result.createdConversations).toBe(1);

    const contact = await db.query.contacts.findFirst({
      where: and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)),
    });
    contactId = contact!.id;

    const lead = await db.query.leads.findFirst({
      where: and(eq(leads.organizationId, orgId), eq(leads.contactId, contactId)),
    });
    expect(lead!.commercialClassification).toBe("LEAD");
    expect(lead!.source).toBe("WHATSAPP");
    leadId = lead!.id;

    const conv = await db.query.conversations.findFirst({
      where: and(
        eq(conversations.organizationId, orgId),
        eq(conversations.contactId, contactId)
      ),
    });
    conversationId = conv!.id;
  });

  it("LEAD → NO_LEAD keeps conversation/messages and sets audit fields", async () => {
    await setLeadCommercialClassification(db, {
      orgId,
      leadId,
      classification: "NO_LEAD",
      reason: "SPAM",
      comment: null,
      actorUserId: null,
    });

    const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) });
    expect(lead!.commercialClassification).toBe("NO_LEAD");
    expect(lead!.noLeadReason).toBe("SPAM");
    expect(lead!.commercialClassifiedAt).toBeTruthy();

    const convs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId));
    expect(convs).toHaveLength(1);

    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    expect(msgs.length).toBeGreaterThan(0);
  });

  it("second inbound on a NO_LEAD contact opens a new LEAD without duplicating contact/conversation", async () => {
    const beforeContacts = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)));
    const beforeLeads = await db
      .select()
      .from(leads)
      .where(eq(leads.contactId, contactId));
    const beforeConvs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId));

    await processWhatsAppInbound(db, orgId, [
      {
        waMessageId: `wamid.cls_${nanoid(10)}`,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Segundo mensaje",
      },
    ]);

    const afterContacts = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)));
    const afterLeads = await db
      .select()
      .from(leads)
      .where(eq(leads.contactId, contactId));
    const afterConvs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId));

    expect(afterContacts).toHaveLength(beforeContacts.length);
    expect(afterLeads).toHaveLength(beforeLeads.length + 1);
    expect(afterConvs).toHaveLength(beforeConvs.length);

    const original = afterLeads.find((l) => l.id === leadId);
    expect(original!.commercialClassification).toBe("NO_LEAD");
    const reopened = afterLeads.find((l) => l.id !== leadId);
    expect(reopened!.commercialClassification).toBe("LEAD");
    expect(reopened!.stage).toBe("NEW");
    expect(afterConvs[0].leadId).toBe(reopened!.id);
  });

  it("NO_LEAD → LEAD restores commercial participation fields", async () => {
    await setLeadCommercialClassification(db, {
      orgId,
      leadId,
      classification: "LEAD",
      actorUserId: null,
    });

    const lead = await db.query.leads.findFirst({ where: eq(leads.id, leadId) });
    expect(lead!.commercialClassification).toBe("LEAD");
    expect(lead!.noLeadReason).toBeNull();
  });

  it("rejects NO_LEAD without reason", async () => {
    await expect(
      setLeadCommercialClassification(db, {
        orgId,
        leadId,
        classification: "NO_LEAD",
        actorUserId: null,
      })
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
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
      /* best-effort */
    }
  });
});
