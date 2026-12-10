/**
 * Integration (local Postgres): prepaga opportunity fields + provider filter, landing email normalization,
 * automatic task ownership and CONTACT_MANAGER user administration.
 * Skips without DATABASE_URL.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db, isDbConfigured } from "@/db";
import {
  activities,
  attributions,
  campaigns,
  contacts,
  conversations,
  leads,
  healthProviders,
  organizations,
  tasks,
  users,
} from "@/db/schema";
import { applyQualificationSoftHandoff } from "@/features/assistant/qualification-store";
import type { SessionUser } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { createLeadFromForm } from "@/services/leads";
import { listLeadsForViewer } from "@/services/leads-list";
import { automaticTaskAssigneeForLead } from "@/services/tasks";
import { createUser, updateUser } from "@/services/users-admin";

const run = isDbConfigured();

describe.runIf(run)("opportunity foundation integration", () => {
  const suffix = nanoid(8).toLowerCase().replace(/[^a-z0-9]/g, "x");
  let orgId = "";
  let otherOrgId = "";
  let agentId = "";
  let otherAgentId = "";
  const contactIds: string[] = [];
  const userIds: string[] = [];
  const campaignIds: string[] = [];
  const providerIds: string[] = [];
  let seq = 0;

  const phone = () => `54988${suffix.replace(/[a-z]/g, "1").slice(0, 6)}${String(seq++).padStart(2, "0")}`;

  async function mkLead(values: Partial<typeof leads.$inferInsert> = {}, org = orgId) {
    const [contact] = await db
      .insert(contacts)
      .values({ organizationId: org, phone: phone(), firstName: "BT" })
      .returning({ id: contacts.id });
    contactIds.push(contact.id);
    const [row] = await db
      .insert(leads)
      .values({ organizationId: org, contactId: contact.id, stage: "NEW", source: "MANUAL", ...values })
      .returning();
    return row;
  }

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
      .values({ name: `BT Other ${suffix}`, slug: `bt-other-${suffix}` })
      .returning({ id: organizations.id });
    otherOrgId = other.id;
    const mkUser = async (tag: string, org: string) => {
      const [u] = await db
        .insert(users)
        .values({
          organizationId: org,
          email: `bt-${tag}-${suffix}@test.local`,
          fullName: `BT ${tag}`,
          role: "AGENT",
          passwordHash: "x",
        })
        .returning({ id: users.id });
      userIds.push(u.id);
      return u.id;
    };
    agentId = await mkUser("agent", orgId);
    otherAgentId = await mkUser("other-agent", otherOrgId);
  });

  describe("prepaga fields", () => {
    const ids: Record<string, string> = {};
    const prov: Record<string, string> = {};

    beforeAll(async () => {
      if (!run) return;
      for (const [key, org] of [["a", orgId], ["b", orgId], ["foreign", otherOrgId]] as const) {
        const [p] = await db
          .insert(healthProviders)
          .values({ organizationId: org, name: `BT ${key} ${suffix}`, slug: `bt-${key}-${suffix}` })
          .returning({ id: healthProviders.id });
        prov[key] = p.id;
        providerIds.push(p.id);
      }
    });

    it("stores family group, income and quote", async () => {
      const row = await mkLead({
        familyGroup: [
          { relation: "TITULAR", age: 42 },
          { relation: "CONYUGE", age: 40 },
        ],
        incomeType: "MONOTRIBUTO",
        zone: "Caballito",
        quotedProviderId: prov.a,
        quotedAmount: "185000.50",
        assignedToId: agentId,
      });
      ids.a = row.id;
      expect(row.familyGroup).toHaveLength(2);
      expect(row.incomeType).toBe("MONOTRIBUTO");
      expect(row.quotedAmount).toBe("185000.50");
      ids.b = (await mkLead({ quotedProviderId: prov.b })).id;
      ids.none = (await mkLead()).id;
      expect((await mkLead()).familyGroup).toEqual([]);
    });

    it("rejects income types outside the enum at the DB level", async () => {
      await expect(
        db.execute(sql`UPDATE leads SET income_type = 'JUBILADO_X' WHERE id = ${ids.none}`)
      ).rejects.toThrow();
    });

    it("filters the leads list by quoted prepaga and ignores unknown values", async () => {
      const mine = new Set(Object.values(ids));
      const list = async (prepaga?: string, role: SessionUser["role"] = "CONTACT_MANAGER", dbUserId: string | null = null) =>
        (await listLeadsForViewer(db, { orgId, role, dbUserId, filters: { prepaga } }))
          .filter((r) => mine.has(r.id));

      expect((await list(prov.a)).map((r) => r.id)).toEqual([ids.a]);
      expect((await list(prov.b)).map((r) => r.id)).toEqual([ids.b]);
      expect(await list("swiss")).toHaveLength(3);
      expect(await list(undefined)).toHaveLength(3);
      expect(await list("all")).toHaveLength(3);

      // The filter never widens AGENT ownership.
      expect((await list(prov.b, "AGENT", agentId)).map((r) => r.id)).toEqual([]);
      expect((await list(prov.a, "AGENT", agentId)).map((r) => r.id)).toEqual([ids.a]);
    });

    it("is isolated per organization", async () => {
      const foreign = await mkLead({ quotedProviderId: prov.foreign, assignedToId: otherAgentId }, otherOrgId);
      const rows = await listLeadsForViewer(db, {
        orgId,
        role: "ADMIN",
        dbUserId: null,
        filters: { prepaga: prov.foreign },
      });
      expect(rows.map((r) => r.id)).not.toContain(foreign.id);
    });
  });

  describe("landing form", () => {
    it("creates a lead, normalizes the email and keeps attribution", async () => {
      const utm = `bt-utm-${suffix}`;
      const [campaign] = await db
        .insert(campaigns)
        .values({ organizationId: orgId, name: `BT ${suffix}`, platform: "META", utmCampaign: utm })
        .returning({ id: campaigns.id });
      campaignIds.push(campaign.id);

      const result = await createLeadFromForm(db, orgId, {
        phone: phone(),
        firstName: "Lucía",
        email: "  Lucia.Gomez@Example.COM ",
        familyGroup: [{ relation: "TITULAR", age: 31 }],
        incomeType: "RELACION_DEPENDENCIA",
        utmCampaign: utm,
        session: {
          visitorId: `v-${suffix}`,
          sessionId: `s-${suffix}`,
          utmSource: "facebook",
          utmMedium: "paid",
          utmCampaign: utm,
          fbclid: "fb-123",
        },
      });
      contactIds.push(result.contactId);

      const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, result.contactId) });
      expect(contact!.email).toBe("lucia.gomez@example.com");
      const lead = await db.query.leads.findFirst({ where: eq(leads.id, result.leadId) });
      expect(lead).toMatchObject({
        incomeType: "RELACION_DEPENDENCIA",
        campaignId: campaign.id,
        assignedToId: null,
        stage: "NEW",
      });
      const attribution = await db.query.attributions.findFirst({
        where: eq(attributions.leadId, result.leadId),
      });
      expect(attribution).toMatchObject({ lastSource: "facebook", lastCampaign: utm, lastFbclid: "fb-123" });
    });

    it("blank email stays null and a repeated phone fills a missing email normalized", async () => {
      const p = phone();
      const first = await createLeadFromForm(db, orgId, { phone: p, firstName: "Ana", email: "   " });
      contactIds.push(first.contactId);
      let contact = await db.query.contacts.findFirst({ where: eq(contacts.id, first.contactId) });
      expect(contact!.email).toBeNull();

      const second = await createLeadFromForm(db, orgId, { phone: p, email: "ANA@Mail.com" });
      expect(second.contactId).toBe(first.contactId);
      contact = await db.query.contacts.findFirst({ where: eq(contacts.id, first.contactId) });
      expect(contact!.email).toBe("ana@mail.com");
    });

    it("does not dedupe contacts by email", async () => {
      const a = await createLeadFromForm(db, orgId, { phone: phone(), email: "Familia@Mail.com" });
      const b = await createLeadFromForm(db, orgId, { phone: phone(), email: "familia@mail.com" });
      contactIds.push(a.contactId, b.contactId);
      expect(a.contactId).not.toBe(b.contactId);
    });
  });

  describe("automatic tasks inherit the lead owner", () => {
    async function handoff(assignedToId: string | null) {
      const lead = await mkLead({ assignedToId });
      const [conv] = await db
        .insert(conversations)
        .values({ organizationId: orgId, contactId: lead.contactId, leadId: lead.id })
        .returning({ id: conversations.id });
      const res = await applyQualificationSoftHandoff(db, {
        organizationId: orgId,
        conversationId: conv.id,
        leadId: lead.id,
        reason: "Calificación completa",
      });
      expect(res.taskCreated).toBe(true);
      const [task] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.leadId, lead.id), eq(tasks.source, "AI")));
      return task;
    }

    it("assigned lead → task assigned to the lead owner", async () => {
      const task = await handoff(agentId);
      expect(task.assignedToId).toBe(agentId);
    });

    it("unassigned lead → task stays unassigned", async () => {
      const task = await handoff(null);
      expect(task.assignedToId).toBeNull();
    });

    it("the helper is org-scoped", async () => {
      const lead = await mkLead({ assignedToId: agentId });
      expect(await automaticTaskAssigneeForLead(db, orgId, lead.id)).toBe(agentId);
      expect(await automaticTaskAssigneeForLead(db, otherOrgId, lead.id)).toBeNull();
    });
  });

  describe("user administration with CONTACT_MANAGER", () => {
    const admin = (): SessionUser => ({
      id: "admin-test",
      role: "ADMIN",
      email: "admin@test.local",
      fullName: "Admin",
      organizationId: orgId,
      organizationSlug: env.NEXT_PUBLIC_ORG_SLUG,
    });

    it("ADMIN creates a CONTACT_MANAGER with a normalized email", async () => {
      const created = await createUser(db, {
        orgId,
        actor: admin(),
        actorUserId: null,
        fullName: "Coordinadora",
        email: `  BT-CM-${suffix}@Test.Local `,
        password: "longenough",
        role: "CONTACT_MANAGER",
      });
      userIds.push(created.id);
      expect(created.role).toBe("CONTACT_MANAGER");
      expect(created.email).toBe(`bt-cm-${suffix}@test.local`);
    });

    it("rejects unknown roles on create and update", async () => {
      await expect(
        createUser(db, {
          orgId,
          actor: admin(),
          actorUserId: null,
          fullName: "X",
          email: `bt-bad-${suffix}@test.local`,
          password: "longenough",
          role: "MANAGER_CONTACT" as never,
        })
      ).rejects.toThrow("ROLE_INVALID");
      await expect(
        updateUser(db, {
          orgId,
          actor: admin(),
          actorUserId: null,
          userId: agentId,
          fullName: "BT agent",
          email: `bt-agent-${suffix}@test.local`,
          role: "ROOT" as never,
          isActive: true,
        })
      ).rejects.toThrow("ROLE_INVALID");
    });

    it("CONTACT_MANAGER cannot create users", async () => {
      await expect(
        createUser(db, {
          orgId,
          actor: { ...admin(), role: "CONTACT_MANAGER" },
          actorUserId: null,
          fullName: "X",
          email: `bt-x-${suffix}@test.local`,
          password: "longenough",
          role: "ADMIN",
        })
      ).rejects.toThrow("FORBIDDEN_USERS");
    });
  });

  afterAll(async () => {
    try {
      if (contactIds.length) {
        const leadRows = await db
          .select({ id: leads.id })
          .from(leads)
          .where(inArray(leads.contactId, contactIds));
        const leadIds = leadRows.map((r) => r.id);
        if (leadIds.length) {
          await db.delete(activities).where(inArray(activities.leadId, leadIds));
          await db.delete(tasks).where(inArray(tasks.leadId, leadIds));
        }
        await db.delete(activities).where(inArray(activities.contactId, contactIds));
        await db.delete(contacts).where(inArray(contacts.id, contactIds));
      }
      if (campaignIds.length) await db.delete(campaigns).where(inArray(campaigns.id, campaignIds));
      if (providerIds.length) await db.delete(healthProviders).where(inArray(healthProviders.id, providerIds));
      if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
      if (otherOrgId) await db.delete(organizations).where(eq(organizations.id, otherOrgId));
    } catch {
      // best-effort cleanup
    }
  });
});
