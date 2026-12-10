/**
 * Integration: which lead (opportunity) an inbound WhatsApp message attaches to.
 * Only open opportunities are reused; NO_LEAD / LOST / WON are never revived.
 * No real WhatsApp call: the service only processes already-parsed payloads.
 * Skips without DATABASE_URL.
 */
import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, isDbConfigured } from "@/db";
import {
  activities,
  contacts,
  conversations,
  leads,
  messages,
  organizations,
  users,
} from "@/db/schema";
import { env } from "@/lib/env";
import { processWhatsAppInbound } from "@/services/whatsapp-inbound";

const run = isDbConfigured();

describe.runIf(run)("WhatsApp inbound opportunity selection", () => {
  const suffix = String(Date.now()).slice(-5) + String(Math.floor(Math.random() * 90 + 10));
  let orgId = "";
  let otherOrgId = "";
  let agentId = "";
  const contactIds: string[] = [];
  let phoneSeq = 0;

  const nextPhone = () => `54977${suffix}${String(phoneSeq++).padStart(2, "0")}`;

  async function inbound(org: string, phone: string, waMessageId = `wamid.opp_${nanoid(12)}`) {
    return processWhatsAppInbound(db, org, [
      {
        waMessageId,
        from: phone,
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: "Hola",
      },
    ]);
  }

  async function seedContact(
    org: string,
    phone: string,
    rows: Array<Partial<typeof leads.$inferInsert> & { key: string; day: number }>,
    conversationLeadKey?: string
  ) {
    const [contact] = await db
      .insert(contacts)
      .values({ organizationId: org, phone, firstName: "Opp", lastName: phone.slice(-4) })
      .returning({ id: contacts.id });
    contactIds.push(contact.id);
    const ids: Record<string, string> = {};
    for (const { key, day, ...values } of rows) {
      const [row] = await db
        .insert(leads)
        .values({
          organizationId: org,
          contactId: contact.id,
          stage: "NEW",
          source: "MANUAL",
          createdAt: new Date(`2026-01-${String(day).padStart(2, "0")}T12:00:00Z`),
          ...values,
        })
        .returning({ id: leads.id });
      ids[key] = row.id;
    }
    if (conversationLeadKey) {
      await db.insert(conversations).values({
        organizationId: org,
        contactId: contact.id,
        leadId: ids[conversationLeadKey],
        mode: "HUMAN_ACTIVE",
      });
    }
    return { contactId: contact.id, ids };
  }

  const leadsOf = (contactId: string) =>
    db.select().from(leads).where(eq(leads.contactId, contactId));

  const conversationOf = async (contactId: string) => {
    const [row] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.contactId, contactId));
    return row;
  };

  beforeAll(async () => {
    if (!run) return;
    let org = await db.query.organizations.findFirst({
      where: eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG),
    });
    if (!org) {
      [org] = await db
        .insert(organizations)
        .values({ name: "Opciones de Salud Test", slug: env.NEXT_PUBLIC_ORG_SLUG })
        .returning();
    }
    orgId = org.id;
    const [other] = await db
      .insert(organizations)
      .values({ name: `Opp Other ${suffix}`, slug: `opp-other-${suffix}` })
      .returning({ id: organizations.id });
    otherOrgId = other.id;
    const [agent] = await db
      .insert(users)
      .values({
        organizationId: orgId,
        email: `opp-agent-${suffix}@test.local`,
        fullName: "Opp Agent",
        role: "AGENT",
        passwordHash: "x",
      })
      .returning({ id: users.id });
    agentId = agent.id;
  });

  it("A: unknown contact → contact + lead NEW, unassigned", async () => {
    const phone = nextPhone();
    const result = await inbound(orgId, phone);
    expect(result).toMatchObject({ createdContacts: 1, createdLeads: 1, createdConversations: 1 });
    const contact = await db.query.contacts.findFirst({
      where: and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)),
    });
    contactIds.push(contact!.id);
    const [row] = await leadsOf(contact!.id);
    expect(row).toMatchObject({
      stage: "NEW",
      source: "WHATSAPP",
      commercialClassification: "LEAD",
      assignedToId: null,
    });
    expect((await conversationOf(contact!.id)).leadId).toBe(row.id);
  });

  it("B: open NEW lead is reused and keeps its owner", async () => {
    const { contactId, ids } = await seedContact(
      orgId,
      nextPhone(),
      [{ key: "open", day: 1, assignedToId: agentId }],
      "open"
    );
    const phone = (await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }))!.phone;
    const result = await inbound(orgId, phone);
    expect(result.createdLeads).toBe(0);
    const rows = await leadsOf(contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0].assignedToId).toBe(agentId);
    expect(rows[0].lastContactAt).toBeTruthy();
    expect((await conversationOf(contactId)).leadId).toBe(ids.open);
  });

  it.each([
    ["C", "LOST" as const, { lostReason: "NO_RESPONSE" as const }],
    ["D", "WON" as const, {}],
  ])("%s: %s lead is not revived → new opportunity", async (_case, stage, extra) => {
    const phone = nextPhone();
    const { contactId, ids } = await seedContact(
      orgId,
      phone,
      [{ key: "closed", day: 1, stage, assignedToId: agentId, ...extra }],
      "closed"
    );
    const result = await inbound(orgId, phone);
    expect(result).toMatchObject({ createdLeads: 1, createdContacts: 0, createdConversations: 0 });

    const rows = await leadsOf(contactId);
    expect(rows).toHaveLength(2);
    const closed = rows.find((r) => r.id === ids.closed)!;
    const created = rows.find((r) => r.id !== ids.closed)!;
    expect(closed.stage).toBe(stage);
    expect(closed.assignedToId).toBe(agentId);
    expect(created).toMatchObject({
      stage: "NEW",
      commercialClassification: "LEAD",
      assignedToId: null,
    });
    expect((await conversationOf(contactId)).leadId).toBe(created.id);

    const [log] = await db
      .select()
      .from(activities)
      .where(and(eq(activities.leadId, created.id), eq(activities.type, "lead_created")));
    expect(log.metadata).toMatchObject({ previous_lead_count: 1 });
  });

  it("E: NO_LEAD contact writing again opens a new commercial lead", async () => {
    const phone = nextPhone();
    const { contactId, ids } = await seedContact(
      orgId,
      phone,
      [{ key: "nolead", day: 1, commercialClassification: "NO_LEAD", noLeadReason: "SPAM" }],
      "nolead"
    );
    const result = await inbound(orgId, phone);
    expect(result.createdLeads).toBe(1);
    const rows = await leadsOf(contactId);
    expect(rows.find((r) => r.id === ids.nolead)!.commercialClassification).toBe("NO_LEAD");
    const created = rows.find((r) => r.id !== ids.nolead)!;
    expect(created).toMatchObject({ commercialClassification: "LEAD", stage: "NEW" });
  });

  it("F: with several leads, attaches to the open one (never terminal / NO_LEAD)", async () => {
    const phone = nextPhone();
    const { contactId, ids } = await seedContact(
      orgId,
      phone,
      [
        { key: "lost", day: 9, stage: "LOST", lostReason: "NO_RESPONSE" },
        { key: "nolead", day: 8, commercialClassification: "NO_LEAD", noLeadReason: "SPAM" },
        { key: "won", day: 7, stage: "WON" },
        { key: "open", day: 2, stage: "CONTACTED", assignedToId: agentId },
      ],
      "lost"
    );
    const result = await inbound(orgId, phone);
    expect(result.createdLeads).toBe(0);
    expect(await leadsOf(contactId)).toHaveLength(4);
    expect((await conversationOf(contactId)).leadId).toBe(ids.open);
  });

  it("F': with two open leads, keeps the conversation's current one", async () => {
    const phone = nextPhone();
    const { contactId, ids } = await seedContact(
      orgId,
      phone,
      [
        { key: "newer", day: 9 },
        { key: "older", day: 1, stage: "QUOTED" },
      ],
      "older"
    );
    await inbound(orgId, phone);
    expect((await conversationOf(contactId)).leadId).toBe(ids.older);
    expect(await leadsOf(contactId)).toHaveLength(2);
  });

  it("G: multi-org — the same phone in another org is never touched", async () => {
    const phone = nextPhone();
    const other = await seedContact(otherOrgId, phone, [{ key: "open", day: 1 }], "open");
    const [before] = await leadsOf(other.contactId);

    const result = await inbound(orgId, phone);
    expect(result).toMatchObject({ createdContacts: 1, createdLeads: 1 });
    const mine = await db.query.contacts.findFirst({
      where: and(eq(contacts.organizationId, orgId), eq(contacts.phone, phone)),
    });
    contactIds.push(mine!.id);
    expect(mine!.id).not.toBe(other.contactId);

    const [after] = await leadsOf(other.contactId);
    expect(after.lastContactAt).toEqual(before.lastContactAt);
    expect(await leadsOf(other.contactId)).toHaveLength(1);
    const [mineLead] = await leadsOf(mine!.id);
    expect(mineLead.organizationId).toBe(orgId);

    // Reverse direction: the other org reuses its own open lead only.
    const back = await inbound(otherOrgId, phone);
    expect(back).toMatchObject({ createdContacts: 0, createdLeads: 0 });
    expect(await leadsOf(mine!.id)).toHaveLength(1);
  });

  it("H: idempotent on wa_message_id — a retried webhook creates nothing", async () => {
    const phone = nextPhone();
    const { contactId } = await seedContact(
      orgId,
      phone,
      [{ key: "lost", day: 1, stage: "LOST", lostReason: "NO_RESPONSE" }],
      "lost"
    );
    const waId = `wamid.opp_${nanoid(12)}`;
    const first = await inbound(orgId, phone, waId);
    expect(first.createdLeads).toBe(1);
    const second = await inbound(orgId, phone, waId);
    expect(second).toMatchObject({ duplicates: 1, createdLeads: 0, createdContacts: 0 });
    expect(await leadsOf(contactId)).toHaveLength(2);
    const conv = await conversationOf(contactId);
    const stored = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), eq(messages.waMessageId, waId)));
    expect(stored).toHaveLength(1);
  });

  afterAll(async () => {
    try {
      if (contactIds.length) {
        await db.delete(activities).where(inArray(activities.contactId, contactIds));
        await db.delete(contacts).where(inArray(contacts.id, contactIds));
      }
      if (agentId) await db.delete(users).where(eq(users.id, agentId));
      if (otherOrgId) await db.delete(organizations).where(eq(organizations.id, otherOrgId));
    } catch {
      // best-effort cleanup
    }
  });
});
