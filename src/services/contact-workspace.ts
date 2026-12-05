import { and, eq, exists, ilike, or, sql, desc, isNull, inArray } from "drizzle-orm";
import { db, type DbClient } from "@/db";
import { contacts, leads, users, conversations, notes, tasks, healthProviders } from "@/db/schema";
import { contactDocuments } from "@/db/contact-records";
import { contactTagAssignments } from "@/db/contact-tags";
import { canViewAllLeads, canViewAllConversations } from "@/lib/auth/policies";
import type { SessionUser, UserRole } from "@/lib/auth/types";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";

export type ContactViewer = { id: string; organizationId: string; role: UserRole };
export class ContactAccessError extends Error {}

export async function contactViewer(session: SessionUser): Promise<ContactViewer> {
  const id = await resolveDbUserId(session);
  if (!id) throw new ContactAccessError();
  const organizationId = UUID.test(session.id) ? session.organizationId : await getDefaultOrganizationId();
  const [user] = await db.select({ id: users.id, organizationId: users.organizationId, role: users.role })
    .from(users).where(and(eq(users.id, id), eq(users.organizationId, organizationId), eq(users.isActive, true)));
  if (!user) throw new ContactAccessError();
  return user;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function contactScope(client: DbClient, viewer: ContactViewer) {
  return and(eq(contacts.organizationId, viewer.organizationId), canViewAllLeads(viewer.role) ? undefined :
    exists(client.select({ id: leads.id }).from(leads).where(and(eq(leads.contactId, contacts.id),
      eq(leads.organizationId, viewer.organizationId), eq(leads.assignedToId, viewer.id)))));
}
export function leadScope(viewer: ContactViewer) {
  return and(eq(leads.organizationId, viewer.organizationId), canViewAllLeads(viewer.role) ? undefined : eq(leads.assignedToId, viewer.id));
}

export async function listContacts(viewer: ContactViewer, query: string, page: number, tagId?: string | null) {
  const q = query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  const tagFilter = tagId && UUID.test(tagId) ? exists(db.select({ x: sql`1` }).from(contactTagAssignments).where(and(
    eq(contactTagAssignments.organizationId, viewer.organizationId), eq(contactTagAssignments.contactId, contacts.id),
    eq(contactTagAssignments.tagId, tagId)))) : undefined;
  const where = and(contactScope(db, viewer), tagFilter, q ? or(
    ilike(sql`concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})`, `%${q}%`),
    ilike(contacts.phone, `%${q}%`), ilike(contacts.email, `%${q}%`)) : undefined);
  const [rows, count] = await Promise.all([
    db.select().from(contacts).where(where).orderBy(desc(contacts.createdAt), contacts.id).limit(30).offset((page - 1) * 30),
    db.select({ total: sql<number>`count(*)::int` }).from(contacts).where(where),
  ]);
  return { rows, total: count[0].total };
}

export async function getContact(viewer: ContactViewer, id: string, client: DbClient = db) {
  if (!UUID.test(id)) throw new ContactAccessError();
  const [contact] = await client.select().from(contacts).where(and(eq(contacts.id, id), contactScope(client, viewer)));
  if (!contact) throw new ContactAccessError();
  return contact;
}

export async function contactOverview(viewer: ContactViewer, id: string) {
  const contact = await getContact(viewer, id);
  const opportunities = await db.select({ id: leads.id, stage: leads.stage, createdAt: leads.createdAt,
    observations: leads.observations, assignee: users.fullName, familyGroup: leads.familyGroup, quotedProvider: healthProviders.name,
    enrollmentDate: leads.enrollmentDate })
    .from(leads).leftJoin(users, and(eq(users.id, leads.assignedToId), eq(users.organizationId, viewer.organizationId)))
    .leftJoin(healthProviders, and(eq(healthProviders.id, leads.quotedProviderId), eq(healthProviders.organizationId, viewer.organizationId)))
    .where(and(eq(leads.contactId, id), leadScope(viewer))).orderBy(desc(leads.createdAt));
  const ids = opportunities.map(l => l.id);
  const [chats, recentNotes, upcoming] = await Promise.all([
    db.select({ id: conversations.id, preview: conversations.lastMessagePreview, at: conversations.lastMessageAt })
      .from(conversations).leftJoin(leads, and(eq(leads.id, conversations.leadId), eq(leads.organizationId, viewer.organizationId)))
      .where(and(eq(conversations.organizationId, viewer.organizationId), eq(conversations.contactId, id),
        canViewAllConversations(viewer.role) ? undefined : eq(leads.assignedToId, viewer.id))).orderBy(desc(conversations.lastMessageAt)).limit(50),
    ids.length ? db.select().from(notes).where(and(eq(notes.organizationId, viewer.organizationId), inArray(notes.leadId, ids))).orderBy(desc(notes.createdAt)).limit(20) : [],
    ids.length ? db.select().from(tasks).where(and(eq(tasks.organizationId, viewer.organizationId), inArray(tasks.leadId, ids),
      canViewAllLeads(viewer.role) ? undefined : eq(tasks.assignedToId, viewer.id), inArray(tasks.status, ["PENDING", "IN_PROGRESS"])))
      .orderBy(tasks.dueAt).limit(20) : [],
  ]);
  return { contact, opportunities, chats, recentNotes, upcoming };
}

export async function listContactDocuments(viewer: ContactViewer, contactId: string) {
  await getContact(viewer, contactId);
  const permittedLead = db.select({ id: leads.id }).from(leads).where(and(eq(leads.contactId, contactId), leadScope(viewer)));
  return db.select({ id: contactDocuments.id, name: contactDocuments.name, category: contactDocuments.category,
    size: contactDocuments.size, createdAt: contactDocuments.createdAt, leadId: contactDocuments.leadId, author: users.fullName })
    .from(contactDocuments).leftJoin(users, eq(users.id, contactDocuments.authorId))
    .where(and(eq(contactDocuments.organizationId, viewer.organizationId), eq(contactDocuments.contactId, contactId),
      canViewAllLeads(viewer.role) ? or(isNull(contactDocuments.leadId), inArray(contactDocuments.leadId, permittedLead)) : inArray(contactDocuments.leadId, permittedLead)))
    .orderBy(desc(contactDocuments.createdAt));
}

// Mutations refresh membership and lock the lead to prevent assignment changing mid-write.
export async function authorizeContactWrite(client: DbClient, viewer: ContactViewer, contactId: string, leadId: string | null) {
  const [current] = await client.select().from(users).where(and(eq(users.id, viewer.id), eq(users.organizationId, viewer.organizationId), eq(users.isActive, true))).for("share");
  if (!current || current.role !== viewer.role) throw new ContactAccessError();
  await getContact(viewer, contactId, client);
  if (!leadId) {
    if (!canViewAllLeads(viewer.role)) throw new ContactAccessError();
    return;
  }
  if (!UUID.test(leadId)) throw new ContactAccessError();
  const [lead] = await client.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.contactId, contactId), leadScope(viewer))).for("share");
  if (!lead) throw new ContactAccessError();
}
