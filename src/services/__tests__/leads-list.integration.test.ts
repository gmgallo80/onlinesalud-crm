/**
 * Integration: "Mis Leads" visibility after assigning a lead (local Postgres).
 * Regression for: ADMIN assigns a lead to an AGENT, the assignment persists,
 * but the AGENT list must include it — and nothing else outside ownership.
 * Skips when DATABASE_URL is not configured.
 */
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "@/db";
import { activities, contacts, leads, organizations, users } from "@/db/schema";
import { canViewLead } from "@/lib/auth/policies";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import type { SessionUser } from "@/lib/auth/types";
import { env } from "@/lib/env";
import { listLeadsForViewer } from "@/services/leads-list";
import { assignLead, listAssignableUsers } from "@/services/ownership";

const run = isDbConfigured();

describe.runIf(run)("leads list ownership integration", () => {
  const suffix = nanoid(8).toLowerCase().replace(/[^a-z0-9]/g, "x");
  let orgId = "";
  let otherOrgId = "";
  const ids: Record<string, string> = {};
  const contactIds: string[] = [];

  const session = (id: string, role: SessionUser["role"], email = `${id}@test`): SessionUser => ({
    id,
    role,
    email,
    fullName: id,
    organizationId: orgId,
    organizationSlug: env.NEXT_PUBLIC_ORG_SLUG,
  });

  async function visibleIds(role: SessionUser["role"], dbUserId: string | null, filters = {}) {
    const rows = await listLeadsForViewer(db, { orgId, role, dbUserId, filters });
    const mine = new Set(Object.values(ids));
    return rows.map((r) => r.id).filter((id) => mine.has(id));
  }

  it("setup fixtures", async () => {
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
      .values({ name: `LL Other ${suffix}`, slug: `ll-other-${suffix}` })
      .returning({ id: organizations.id });
    otherOrgId = other.id;

    const mkUser = async (
      tag: string,
      role: SessionUser["role"],
      extra: Partial<typeof users.$inferInsert> = {}
    ) => {
      const [u] = await db
        .insert(users)
        .values({
          organizationId: orgId,
          email: `ll-${tag}-${suffix}@test.local`,
          fullName: `LL ${tag}`,
          role,
          passwordHash: "x",
          ...extra,
        })
        .returning({ id: users.id });
      return u.id;
    };
    ids.admin = await mkUser("admin", "ADMIN");
    ids.manager = await mkUser("manager", "MANAGER");
    ids.agentA = await mkUser("agent-a", "AGENT");
    ids.agentB = await mkUser("agent-b", "AGENT");
    ids.demoAgent = await mkUser("demo", "AGENT", { isDemo: true, fullName: `Agente Demo ${suffix}` });
    ids.inactive = await mkUser("inactive", "AGENT", { isActive: false });
    ids.otherOrgAgent = await mkUser("other", "AGENT", { organizationId: otherOrgId });

    const mkLead = async (
      n: string,
      values: Partial<typeof leads.$inferInsert> = {},
      org = orgId
    ) => {
      const [c] = await db
        .insert(contacts)
        .values({ organizationId: org, phone: `54933${suffix}${n}`, firstName: "LL", lastName: n })
        .returning({ id: contacts.id });
      contactIds.push(c.id);
      const [l] = await db
        .insert(leads)
        .values({ organizationId: org, contactId: c.id, stage: "NEW", source: "MANUAL", ...values })
        .returning({ id: leads.id });
      return l.id;
    };
    // "Ingrid Corvera" case: starts assigned to the admin.
    ids.leadAssigned = await mkLead("01", { assignedToId: ids.admin });
    ids.leadUnassigned = await mkLead("02");
    ids.leadAgentB = await mkLead("03", { assignedToId: ids.agentB });
    ids.leadNoLead = await mkLead("04", { assignedToId: ids.agentA, commercialClassification: "NO_LEAD" });
    // Corrupt-on-purpose: other-org lead pointing at agent A must still be invisible.
    ids.leadOtherOrg = await mkLead("05", { assignedToId: ids.agentA }, otherOrgId);
  });

  it("6: Admin → Agent A persists the exact users.id and logs the reassignment", async () => {
    const result = await assignLead({
      db,
      orgId,
      leadId: ids.leadAssigned,
      newAssigneeUserId: ids.agentA,
      actorUserId: ids.admin,
      actorRole: "ADMIN",
      actorName: "LL admin",
    });
    expect(result).toEqual({ previousAssigneeUserId: ids.admin, newAssigneeUserId: ids.agentA });
    const [row] = await db.select().from(leads).where(eq(leads.id, ids.leadAssigned));
    expect(row.assignedToId).toBe(ids.agentA);
    const [log] = await db
      .select()
      .from(activities)
      .where(and(eq(activities.leadId, ids.leadAssigned), eq(activities.type, "lead_reassigned")));
    expect(log.metadata).toMatchObject({
      previous_assignee_user_id: ids.admin,
      new_assignee_user_id: ids.agentA,
    });
  });

  it("1/7: Agent A's list includes the lead right after the assignment", async () => {
    const dbUserId = await resolveDbUserId(session(ids.agentA, "AGENT"));
    expect(dbUserId).toBe(ids.agentA);
    expect(await visibleIds("AGENT", dbUserId)).toEqual([ids.leadAssigned]);
    expect(canViewLead(session(ids.agentA, "AGENT"), { assignedToId: ids.agentA }, ids.agentA)).toBe(true);
  });

  it("2: Agent B does not see Agent A's lead (list or detail)", async () => {
    expect(await visibleIds("AGENT", ids.agentB)).toEqual([ids.leadAgentB]);
    expect(canViewLead(session(ids.agentB, "AGENT"), { assignedToId: ids.agentA }, ids.agentB)).toBe(false);
  });

  it("3: unassigned leads are never visible to an agent", async () => {
    expect(await visibleIds("AGENT", ids.agentA)).not.toContain(ids.leadUnassigned);
    expect(canViewLead(session(ids.agentA, "AGENT"), { assignedToId: null }, ids.agentA)).toBe(false);
  });

  it("4: leads of another organization are not visible", async () => {
    expect(await visibleIds("AGENT", ids.agentA)).not.toContain(ids.leadOtherOrg);
    await expect(
      assignLead({
        db,
        orgId,
        leadId: ids.leadUnassigned,
        newAssigneeUserId: ids.otherOrgAgent,
        actorUserId: ids.admin,
        actorRole: "ADMIN",
        actorName: "LL admin",
      })
    ).rejects.toThrow("ASSIGNEE_NOT_FOUND");
  });

  it("5: ADMIN and MANAGER keep seeing every commercial lead of the org", async () => {
    for (const [role, id] of [
      ["ADMIN", ids.admin],
      ["MANAGER", ids.manager],
    ] as const) {
      const seen = await visibleIds(role, id);
      expect(seen).toEqual(
        expect.arrayContaining([ids.leadAssigned, ids.leadUnassigned, ids.leadAgentB])
      );
      expect(seen).not.toContain(ids.leadOtherOrg);
    }
    expect(await visibleIds("ADMIN", ids.admin, { responsable: ids.agentA })).toEqual([ids.leadAssigned]);
    expect(await visibleIds("ADMIN", ids.admin, { responsable: "unassigned" })).toContain(ids.leadUnassigned);
  });

  it("agents cannot widen the list with the assignee filter; bad filters fail closed", async () => {
    expect(await visibleIds("AGENT", ids.agentA, { responsable: ids.agentB })).toEqual([ids.leadAssigned]);
    expect(await visibleIds("AGENT", ids.agentA, { responsable: "unassigned" })).toEqual([ids.leadAssigned]);
    expect(await visibleIds("ADMIN", ids.admin, { responsable: "not-a-uuid" })).toEqual([]);
    expect(await visibleIds("ADMIN", ids.admin, { estado: "toString" })).toEqual(
      expect.arrayContaining([ids.leadAssigned])
    );
    expect(await visibleIds("AGENT", null)).toEqual([]);
  });

  it("NO_LEAD classification is excluded from every role's list, even when assigned", async () => {
    expect(await visibleIds("AGENT", ids.agentA)).not.toContain(ids.leadNoLead);
    expect(await visibleIds("ADMIN", ids.admin)).not.toContain(ids.leadNoLead);
    // Detail access still follows ownership.
    expect(canViewLead(session(ids.agentA, "AGENT"), { assignedToId: ids.agentA }, ids.agentA)).toBe(true);
  });

  it("8: demo users get no special case (same id-based ownership)", async () => {
    await assignLead({
      db,
      orgId,
      leadId: ids.leadUnassigned,
      newAssigneeUserId: ids.demoAgent,
      actorUserId: ids.admin,
      actorRole: "ADMIN",
      actorName: "LL admin",
    });
    const demoSession = session(ids.demoAgent, "AGENT", `ll-demo-${suffix}@test.local`);
    expect(await resolveDbUserId(demoSession)).toBe(ids.demoAgent);
    expect(await visibleIds("AGENT", ids.demoAgent)).toEqual([ids.leadUnassigned]);
    expect(await visibleIds("AGENT", ids.agentA)).not.toContain(ids.leadUnassigned);
    // Inactive users cannot receive leads.
    await expect(
      assignLead({
        db,
        orgId,
        leadId: ids.leadUnassigned,
        newAssigneeUserId: ids.inactive,
        actorUserId: ids.admin,
        actorRole: "ADMIN",
        actorName: "LL admin",
      })
    ).rejects.toThrow("ASSIGNEE_NOT_FOUND");
  });

  it("assignable options are org-scoped, active-only and distinguishable", async () => {
    const options = await listAssignableUsers(db, orgId);
    const optionIds = options.map((o) => o.id);
    expect(optionIds).toEqual(expect.arrayContaining([ids.agentA, ids.agentB, ids.demoAgent]));
    expect(optionIds).not.toContain(ids.inactive);
    expect(optionIds).not.toContain(ids.otherOrgAgent);
  });

  it("agents cannot assign leads", async () => {
    await expect(
      assignLead({
        db,
        orgId,
        leadId: ids.leadAgentB,
        newAssigneeUserId: ids.agentA,
        actorUserId: ids.agentA,
        actorRole: "AGENT",
        actorName: "LL agent",
      })
    ).rejects.toThrow("FORBIDDEN_ASSIGN");
  });

  afterAll(async () => {
    try {
      if (contactIds.length) {
        await db.delete(activities).where(inArray(activities.contactId, contactIds));
        await db.delete(leads).where(inArray(leads.contactId, contactIds));
        await db.delete(contacts).where(inArray(contacts.id, contactIds));
      }
      const userIds = Object.entries(ids)
        .filter(([k]) => !k.startsWith("lead"))
        .map(([, v]) => v);
      if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
      if (otherOrgId) await db.delete(organizations).where(eq(organizations.id, otherOrgId));
    } catch {
      // best-effort cleanup
    }
  });
});
