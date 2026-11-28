import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import { organizations, users, contacts, leads, conversations, notes, tasks } from "@/db/schema";
import { contactDocuments } from "@/db/contact-records";
import { contactViewer, contactOverview, listContacts, listContactDocuments, authorizeContactWrite, getContact, type ContactViewer } from "../contact-workspace";
import type { SessionUser } from "@/lib/auth/types";
import { GET } from "@/app/admin/contacts/[id]/documents/[documentId]/route";
import { POST } from "@/app/admin/contacts/[id]/documents/route";

const auth = vi.hoisted(() => ({ session: null as SessionUser | null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => auth.session }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.runIf(isDbConfigured())("contact workspace permissions and persistence", () => {
  let manager: ContactViewer, agent: ContactViewer, contactId: string, ownLead: string, otherLead: string, foreignContact: string, otherOrg: string, orphan: string;
  let generalDoc: string, ownDoc: string, otherDoc: string;
  function session(v: ContactViewer): SessionUser { return { ...v, fullName: "Test", email: "test@example.invalid", organizationSlug: "test" }; }
  beforeAll(async () => {
    const [org, foreign] = await db.insert(organizations).values([{ name: "Workspace test", slug: randomUUID() }, { name: "Foreign test", slug: randomUUID() }]).returning();
    otherOrg = foreign.id;
    const [m, a] = await db.insert(users).values([{ organizationId: org.id, fullName: "Coordinación", role: "CONTACT_MANAGER", email: `${randomUUID()}@example.invalid` }, { organizationId: org.id, fullName: "Agente", role: "AGENT", email: `${randomUUID()}@example.invalid` }]).returning();
    manager = { id: m.id, role: m.role, organizationId: org.id }; agent = { id: a.id, role: a.role, organizationId: org.id };
    const [c, f, o] = await db.insert(contacts).values([{ organizationId: org.id, firstName: "María", lastName: "Prueba", phone: "5491100001111" }, { organizationId: foreign.id, phone: "5491100002222" }, { organizationId: org.id, firstName: "Sin oportunidades", phone: "5491100003333" }]).returning();
    contactId = c.id; foreignContact = f.id; orphan = o.id;
    const [l1, l2] = await db.insert(leads).values([{ organizationId: org.id, contactId, assignedToId: a.id, stage: "LOST" }, { organizationId: org.id, contactId, assignedToId: m.id }]).returning(); ownLead = l1.id; otherLead = l2.id;
    await db.insert(conversations).values([{ organizationId: org.id, contactId, leadId: ownLead, lastMessagePreview: "Visible" }, { organizationId: org.id, contactId, leadId: otherLead, lastMessagePreview: "Private" }]);
    await db.insert(notes).values([{ organizationId: org.id, leadId: ownLead, body: "Visible" }, { organizationId: org.id, leadId: otherLead, body: "Private" }]);
    await db.insert(tasks).values([{ organizationId: org.id, leadId: ownLead, title: "Visible", assignedToId: a.id }, { organizationId: org.id, leadId: ownLead, title: "Private", assignedToId: m.id }]);
    [generalDoc, ownDoc, otherDoc] = [randomUUID(), randomUUID(), randomUUID()];
    await db.insert(contactDocuments).values([null, ownLead, otherLead].map((leadId, i) => ({ id: [generalDoc, ownDoc, otherDoc][i], organizationId: org.id, contactId, leadId, name: "prueba.pdf", category: "Otro", mime: "application/pdf", size: 5, contentBase64: Buffer.from("%PDF-").toString("base64"), authorId: m.id })));
  });
  afterAll(async () => {
    if (!manager) return;
    await db.delete(contactDocuments).where(eq(contactDocuments.organizationId, manager.organizationId));
    await db.delete(organizations).where(eq(organizations.id, manager.organizationId));
    await db.delete(organizations).where(eq(organizations.id, otherOrg));
  });
  it("retains closed-opportunity contacts and scopes the directory", async () => {
    const own = await listContacts(agent, "María Prueba", 1);
    expect(own.rows.map(c => c.id)).toEqual([contactId]);
    expect((await listContacts(agent, "", 1)).total).toBe(1);
    expect((await listContacts(manager, "", 1)).total).toBe(2);
    await expect(getContact(agent, orphan)).rejects.toThrow();
    await expect(getContact(manager, foreignContact)).rejects.toThrow();
    await expect(getContact(manager, "invalid")).rejects.toThrow();
  });
  it("filters sibling opportunities, conversations, notes and task assignments", async () => {
    const data = await contactOverview(agent, contactId);
    expect(data.opportunities.map(l => l.id)).toEqual([ownLead]);
    expect(data.chats.map(c => c.preview)).toEqual(["Visible"]);
    expect(data.recentNotes.map(n => n.body)).toEqual(["Visible"]);
    expect(data.upcoming.map(t => t.title)).toEqual(["Visible"]);
  });
  it("does not leak general or sibling documents to agents", async () => {
    expect((await listContactDocuments(agent, contactId)).map(d => d.id)).toEqual([ownDoc]);
    expect((await listContactDocuments(manager, contactId))).toHaveLength(3);
    auth.session = session(agent);
    for (const documentId of [generalDoc, otherDoc]) expect((await GET(new Request("http://localhost"), { params: Promise.resolve({ id: contactId, documentId }) })).status).toBe(404);
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: contactId, documentId: ownDoc }) });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("%PDF-");
  });
  it("blocks foreign lead writes, contact-level agent uploads, inactive users and stale roles", async () => {
    await expect(db.transaction(tx => authorizeContactWrite(tx, agent, contactId, null))).rejects.toThrow();
    await expect(db.transaction(tx => authorizeContactWrite(tx, agent, contactId, otherLead))).rejects.toThrow();
    await expect(db.transaction(tx => authorizeContactWrite(tx, { ...agent, role: "ADMIN" }, contactId, ownLead))).rejects.toThrow();
    await db.update(users).set({ isActive: false }).where(eq(users.id, agent.id));
    await expect(contactViewer(session(agent))).rejects.toThrow();
    await db.update(users).set({ isActive: true }).where(eq(users.id, agent.id));
  });
  it("enforces upload origin, signature and ownership; stores/downloads private bytes", async () => {
    auth.session = session(agent);
    const make = (content: string, leadId = ownLead, origin = "http://localhost") => {
      const f = new FormData(); f.set("file", new File([content], "prueba.pdf", { type: "application/pdf" })); f.set("category", "DNI"); f.set("leadId", leadId); f.set("requestId", randomUUID());
      return new Request("http://localhost/upload", { method: "POST", headers: { origin }, body: f });
    };
    const context = { params: Promise.resolve({ id: contactId }) };
    expect((await POST(make("%PDF-test", ownLead, "https://other.invalid"), context)).status).toBe(403);
    expect((await POST(make("<script>bad</script>"), context)).status).toBe(400);
    expect((await POST(make("%PDF-test", otherLead), context)).status).toBe(400);
    expect((await POST(make("%PDF-test"), context)).status).toBe(200);
    expect((await listContactDocuments(agent, contactId))).toHaveLength(2);
  });
});
