/**
 * Integration: CONTACT_MANAGER through the real server actions (local Postgres).
 * Covers ownership-independent access, assignment, tasks, notes, stage changes,
 * inbox reply (WhatsApp client mocked — never a real provider call), and the
 * AGENT / cross-org anti-IDOR guarantees. Skips without DATABASE_URL.
 */
import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db, isDbConfigured } from "@/db";
import {
  activities,
  contacts,
  conversations,
  leads,
  messages,
  notes,
  organizations,
  tasks,
  users,
} from "@/db/schema";
import type { SessionUser, UserRole } from "@/lib/auth/types";
import { env } from "@/lib/env";

const getSession = vi.hoisted(() => vi.fn());
const sendText = vi.hoisted(() => vi.fn());
const sendTemplate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({ getSession }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/integrations/whatsapp", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/integrations/whatsapp")>();
  return {
    ...actual,
    getWhatsAppClient: () => ({
      mode: "mock" as const,
      sendText,
      sendTemplate,
      verifyWebhook: () => null,
      parseInbound: () => [],
    }),
  };
});

import {
  addNote,
  assignInboxLead,
  changeStage,
  markConversationRead,
  returnToAI,
  sendInboxMessage,
  takeConversation,
} from "@/features/leads/actions";
import { createTaskAction, updateTaskAction } from "@/features/tasks/actions";
import { saveLeadHealthNotes } from "@/features/leads/health-plan-actions";
import { listLeadsForViewer } from "@/services/leads-list";
import { assertCanAccessLead, assignLead } from "@/services/ownership";
import { listTasks } from "@/services/tasks";

const run = isDbConfigured();

describe.runIf(run)("CONTACT_MANAGER server actions integration", () => {
  const suffix = nanoid(8).toLowerCase().replace(/[^a-z0-9]/g, "x");
  let orgId = "";
  let otherOrgId = "";
  const u: Record<string, string> = {};
  const l: Record<string, string> = {};
  const c: Record<string, string> = {};
  const conv: Record<string, string> = {};
  const roles: Record<string, UserRole> = {};

  function sessionOf(key: string): SessionUser {
    return {
      id: u[key],
      role: roles[key],
      email: `cm-${key}-${suffix}@test.local`,
      fullName: `CM ${key}`,
      organizationId: orgId,
      organizationSlug: env.NEXT_PUBLIC_ORG_SLUG,
    };
  }
  const actAs = (key: string) => getSession.mockResolvedValue(sessionOf(key));

  async function visible(key: string, filters = {}) {
    const rows = await listLeadsForViewer(db, {
      orgId,
      role: roles[key],
      dbUserId: u[key],
      filters,
    });
    const mine = new Set(Object.values(l));
    return rows.map((r) => r.id).filter((id) => mine.has(id)).sort();
  }

  beforeEach(() => {
    getSession.mockReset();
    sendText.mockReset();
    sendTemplate.mockReset();
    sendText.mockImplementation(async () => ({
      status: "mocked" as const,
      messageId: `wamid.cm_${nanoid(10)}`,
    }));
  });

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
      .values({ name: `CM Other ${suffix}`, slug: `cm-other-${suffix}` })
      .returning({ id: organizations.id });
    otherOrgId = other.id;

    const mkUser = async (key: string, role: UserRole, org = orgId) => {
      const [row] = await db
        .insert(users)
        .values({
          organizationId: org,
          email: `cm-${key}-${suffix}@test.local`,
          fullName: `CM ${key}`,
          role,
          passwordHash: "x",
        })
        .returning({ id: users.id });
      u[key] = row.id;
      roles[key] = role;
    };
    await mkUser("admin", "ADMIN");
    await mkUser("manager", "MANAGER");
    await mkUser("cm", "CONTACT_MANAGER");
    await mkUser("agentA", "AGENT");
    await mkUser("agentB", "AGENT");
    await mkUser("cmOther", "CONTACT_MANAGER", otherOrgId);
    await mkUser("agentOther", "AGENT", otherOrgId);

    const mkLead = async (
      key: string,
      assignedToId: string | null,
      org = orgId
    ) => {
      const [contact] = await db
        .insert(contacts)
        .values({
          organizationId: org,
          phone: `54955${suffix}${Object.keys(l).length}`,
          firstName: "CM",
          lastName: key,
        })
        .returning({ id: contacts.id });
      c[key] = contact.id;
      const [lead] = await db
        .insert(leads)
        .values({
          organizationId: org,
          contactId: contact.id,
          stage: "NEW",
          source: "MANUAL",
          assignedToId,
        })
        .returning({ id: leads.id });
      l[key] = lead.id;
      const [conversation] = await db
        .insert(conversations)
        .values({
          organizationId: org,
          contactId: contact.id,
          leadId: lead.id,
          mode: "AI_ACTIVE",
          lastCustomerMessageAt: new Date(),
          unreadCount: 2,
        })
        .returning({ id: conversations.id });
      conv[key] = conversation.id;
    };
    await mkLead("a", u.agentA);
    await mkLead("b", u.agentB);
    await mkLead("unassigned", null);
    await mkLead("other", u.agentOther, otherOrgId);
  });

  describe("visibility", () => {
    it("CM sees leads of agent A, agent B and unassigned (not other org)", async () => {
      expect(await visible("cm")).toEqual([l.a, l.b, l.unassigned].sort());
      for (const key of ["a", "b", "unassigned"]) {
        await expect(
          assertCanAccessLead(db, {
            session: sessionOf("cm"),
            dbUserId: u.cm,
            orgId,
            leadId: l[key],
          })
        ).resolves.toMatchObject({ id: l[key] });
      }
    });

    it("MANAGER and ADMIN keep seeing everything", async () => {
      expect(await visible("manager")).toEqual([l.a, l.b, l.unassigned].sort());
      expect(await visible("admin")).toEqual([l.a, l.b, l.unassigned].sort());
    });

    it("AGENT A sees only its own lead and cannot open B's", async () => {
      expect(await visible("agentA")).toEqual([l.a]);
      await expect(
        assertCanAccessLead(db, {
          session: sessionOf("agentA"),
          dbUserId: u.agentA,
          orgId,
          leadId: l.b,
        })
      ).rejects.toThrow("FORBIDDEN_LEAD");
    });

    it("AGENT cannot escalate through filters / query params", async () => {
      expect(await visible("agentA", { responsable: u.agentB })).toEqual([l.a]);
      expect(await visible("agentA", { responsable: "all" })).toEqual([l.a]);
      expect(await visible("agentA", { responsable: "unassigned" })).toEqual([l.a]);
    });

    it("CM of another org sees nothing of this org", async () => {
      const rows = await listLeadsForViewer(db, {
        orgId: otherOrgId,
        role: "CONTACT_MANAGER",
        dbUserId: u.cmOther,
      });
      const ids = rows.map((r) => r.id);
      expect(ids).toContain(l.other);
      for (const key of ["a", "b", "unassigned"]) expect(ids).not.toContain(l[key]);
      await expect(
        assertCanAccessLead(db, {
          session: { ...sessionOf("cmOther"), organizationId: otherOrgId },
          dbUserId: u.cmOther,
          orgId: otherOrgId,
          leadId: l.a,
        })
      ).rejects.toThrow("FORBIDDEN_LEAD");
    });
  });

  describe("assignment", () => {
    it("CM assigns an unassigned lead and reassigns it", async () => {
      actAs("cm");
      expect(await assignInboxLead({ leadId: l.unassigned, assigneeUserId: u.agentA })).toEqual({ ok: true });
      expect(await assignInboxLead({ leadId: l.unassigned, assigneeUserId: u.agentB })).toEqual({ ok: true });
      const [row] = await db.select().from(leads).where(eq(leads.id, l.unassigned));
      expect(row.assignedToId).toBe(u.agentB);
      const logs = await db
        .select({ type: activities.type, actor: activities.actorUserId })
        .from(activities)
        .where(eq(activities.leadId, l.unassigned));
      expect(logs).toEqual(
        expect.arrayContaining([
          { type: "lead_assigned", actor: u.cm },
          { type: "lead_reassigned", actor: u.cm },
        ])
      );
      // restore for later tests
      expect(await assignInboxLead({ leadId: l.unassigned, assigneeUserId: null })).toEqual({ ok: true });
    });

    it("CM cannot assign to a user of another org", async () => {
      actAs("cm");
      const res = await assignInboxLead({ leadId: l.a, assigneeUserId: u.agentOther });
      expect(res.ok).toBe(false);
      const [row] = await db.select().from(leads).where(eq(leads.id, l.a));
      expect(row.assignedToId).toBe(u.agentA);
    });

    it("cross-org assignment is refused by the service", async () => {
      await expect(
        assignLead({
          db,
          orgId: otherOrgId,
          leadId: l.a,
          newAssigneeUserId: u.agentOther,
          actorUserId: u.cmOther,
          actorRole: "CONTACT_MANAGER",
          actorName: "CM other",
        })
      ).rejects.toThrow("LEAD_NOT_FOUND");
    });

    it("AGENT cannot assign via direct action call", async () => {
      actAs("agentA");
      const res = await assignInboxLead({ leadId: l.a, assigneeUserId: u.agentB });
      expect(res).toEqual({ ok: false, error: "No tenés permiso para asignar" });
      const [row] = await db.select().from(leads).where(eq(leads.id, l.a));
      expect(row.assignedToId).toBe(u.agentA);
    });
  });

  describe("tasks", () => {
    let taskId = "";

    it("CM creates a task on agent B's lead assigned to agent A", async () => {
      actAs("cm");
      const res = await createTaskAction({
        title: "Llamar",
        leadId: l.b,
        assignedToId: u.agentA,
        dueDate: "2030-01-01",
      });
      expect(res.ok).toBe(true);
      taskId = (res as { taskId: string }).taskId;
      const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId));
      expect(row.assignedToId).toBe(u.agentA);
    });

    it("CM reassigns / modifies the task", async () => {
      actAs("cm");
      const res = await updateTaskAction({
        taskId,
        title: "Llamar de nuevo",
        assignedToId: u.agentB,
        dueDate: "2030-01-02",
      });
      expect(res).toEqual({ ok: true });
      const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId));
      expect(row.assignedToId).toBe(u.agentB);
      expect(row.title).toBe("Llamar de nuevo");
    });

    it("CM sees every task; AGENT A does not see B's", async () => {
      const cmTasks = await listTasks(db, { orgId, session: sessionOf("cm"), dbUserId: u.cm });
      expect(cmTasks.map((t) => t.id)).toContain(taskId);
      const agentTasks = await listTasks(db, {
        orgId,
        session: sessionOf("agentA"),
        dbUserId: u.agentA,
      });
      expect(agentTasks.map((t) => t.id)).not.toContain(taskId);
    });

    it("AGENT cannot create tasks on foreign leads or for other users", async () => {
      actAs("agentA");
      expect(
        await createTaskAction({ title: "x", leadId: l.b, dueDate: "2030-01-01" })
      ).toEqual({ ok: false, error: "No tenés acceso a este lead" });
      expect(
        await createTaskAction({
          title: "x",
          leadId: l.a,
          assignedToId: u.agentB,
          dueDate: "2030-01-01",
        })
      ).toEqual({ ok: false, error: "No podés asignar la tarea a otro usuario" });
      expect(
        await updateTaskAction({ taskId, title: "hack", dueDate: "2030-01-01" })
      ).toEqual({ ok: false, error: "No tenés acceso a esta tarea" });
    });
  });

  describe("notes and stage", () => {
    it("CM adds notes on any lead", async () => {
      actAs("cm");
      expect(await addNote({ leadId: l.b, body: "Nota del CM" })).toEqual({ ok: true });
      const rows = await db.select().from(notes).where(eq(notes.leadId, l.b));
      expect(rows.map((n) => n.authorId)).toContain(u.cm);
    });

    it("CM changes stage, marks LOST and WON", async () => {
      actAs("cm");
      expect(await changeStage({ leadId: l.b, toStage: "CONTACTED" })).toEqual({ ok: true });
      expect(
        await changeStage({ leadId: l.b, toStage: "LOST", lostReason: "NO_RESPONSE" })
      ).toEqual({ ok: true });
      expect(await changeStage({ leadId: l.unassigned, toStage: "WON" })).toEqual({ ok: true });
      const rows = await db
        .select({ id: leads.id, stage: leads.stage })
        .from(leads)
        .where(inArray(leads.id, [l.b, l.unassigned]));
      expect(Object.fromEntries(rows.map((r) => [r.id, r.stage]))).toEqual({
        [l.b]: "LOST",
        [l.unassigned]: "WON",
      });
    });

    it("AGENT A cannot touch B's lead; nobody reaches another org's lead", async () => {
      actAs("agentA");
      expect(await addNote({ leadId: l.b, body: "x" })).toEqual({
        ok: false,
        error: "No tenés acceso a este lead",
      });
      expect(await changeStage({ leadId: l.b, toStage: "NEW" })).toEqual({
        ok: false,
        error: "No tenés acceso a este lead",
      });
      actAs("cm");
      expect(await changeStage({ leadId: l.other, toStage: "CONTACTED" })).toEqual({
        ok: false,
        error: "No tenés acceso a este lead",
      });
      const [row] = await db.select().from(leads).where(eq(leads.id, l.other));
      expect(row.stage).toBe("NEW");
    });
  });

  describe("inbox", () => {
    it("CM reads, takes and replies to agent B's conversation (mocked provider)", async () => {
      actAs("cm");
      expect(await markConversationRead(conv.b)).toEqual({ ok: true });
      expect(await takeConversation(conv.b)).toEqual({ ok: true });
      const res = await sendInboxMessage({ conversationId: conv.b, body: "Hola, soy del equipo" });
      expect(res.ok).toBe(true);
      expect(sendText).toHaveBeenCalledTimes(1);
      const [msg] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.conversationId, conv.b), eq(messages.direction, "OUTBOUND")));
      expect(msg.senderUserId).toBe(u.cm);
      expect(msg.status).toBe("SENT");
    });

    it("CM replies on an unassigned lead's conversation", async () => {
      actAs("cm");
      const res = await sendInboxMessage({ conversationId: conv.unassigned, body: "Hola" });
      expect(res.ok).toBe(true);
    });

    it("CM cannot hand B's conversation back to the AI", async () => {
      actAs("cm");
      expect(await returnToAI(conv.b)).toEqual({
        ok: false,
        error: "Solo podés reactivar IA en tus leads",
      });
    });

    it("AGENT A cannot read, take or reply to B's conversation", async () => {
      actAs("agentA");
      expect(await markConversationRead(conv.b)).toEqual({ ok: false, error: "FORBIDDEN" });
      expect(await takeConversation(conv.b)).toEqual({
        ok: false,
        error: "No tenés acceso a esta conversación",
      });
      expect(await sendInboxMessage({ conversationId: conv.b, body: "x" })).toEqual({
        ok: false,
        error: "No tenés acceso a esta conversación",
      });
      expect(sendText).not.toHaveBeenCalled();
    });

    it("AGENT A still replies on its own conversation", async () => {
      actAs("agentA");
      const res = await sendInboxMessage({ conversationId: conv.a, body: "Hola" });
      expect(res.ok).toBe(true);
      expect(sendText).toHaveBeenCalledTimes(1);
    });

    it("CM cannot reach another org's conversation", async () => {
      actAs("cm");
      expect(await sendInboxMessage({ conversationId: conv.other, body: "x" })).toEqual({
        ok: false,
        error: "No tenés acceso a esta conversación",
      });
      expect(sendText).not.toHaveBeenCalled();
    });
  });

  describe("health data (preexistencias)", () => {
    it("CM never writes health notes; AGENT only on own leads", async () => {
      actAs("cm");
      expect((await saveLeadHealthNotes(l.b, { body: "x", hasPreexisting: true })).ok).toBe(false);
      actAs("agentA");
      expect((await saveLeadHealthNotes(l.b, { body: "x", hasPreexisting: true })).ok).toBe(false);
      expect((await saveLeadHealthNotes(l.a, { body: "Asma leve", hasPreexisting: true })).ok).toBe(true);
    });
  });

  afterAll(async () => {
    try {
      const leadIds = Object.values(l);
      const contactIds = Object.values(c);
      if (leadIds.length) {
        await db.delete(activities).where(inArray(activities.leadId, leadIds));
        await db.delete(tasks).where(inArray(tasks.leadId, leadIds));
        await db.delete(notes).where(inArray(notes.leadId, leadIds));
      }
      if (contactIds.length) {
        await db.delete(activities).where(inArray(activities.contactId, contactIds));
        await db.delete(contacts).where(inArray(contacts.id, contactIds));
      }
      const userIds = Object.values(u);
      if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
      if (otherOrgId) await db.delete(organizations).where(eq(organizations.id, otherOrgId));
    } catch {
      // best-effort cleanup
    }
  });
});
