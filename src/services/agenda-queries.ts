/**
 * Commercial agenda: reads. Linked contacts / opportunities are
 * masked unless the viewer can already see them through the existing scopes.
 */
import { aliasedTable, and, asc, desc, eq, gt, gte, inArray, lt, ne, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { appointments, googleCalendarConnections as gcc } from "@/db/agenda";
import { activities, contacts, healthProviders, leads, tasks, users } from "@/db/schema";
import {
  allowedTransitions,
  type AppointmentStatus,
  type AppointmentType,
  type SyncStatus,
} from "@/features/agenda/domain";
import { SCOPE_FREEBUSY } from "@/integrations/google-calendar/config";
import { grantedScopes } from "@/integrations/google-calendar/oauth";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { canAssignTaskToOthers } from "@/lib/auth/policies";
import { displayName } from "@/lib/utils";
import { appointmentScope, managesAllAppointments, AgendaAccessError, type AgendaActor } from "@/services/agenda";
import { getContact, leadScope, UUID } from "@/services/contact-workspace";
import { accessTokenFor, type GoogleDeps } from "@/services/google-access";
import { listAssignableUsers } from "@/services/ownership";

export type LinkView = { id: string; label: string } | "hidden" | null;

export type AppointmentListItem = {
  id: string;
  type: AppointmentType;
  status: AppointmentStatus;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  assignedToId: string;
  assigneeName: string;
  syncStatus: SyncStatus;
  contact: LinkView;
  lead: LinkView;
};

const assignee = aliasedTable(users, "assignee");

function visibility(actor: AgendaActor) {
  if (managesAllAppointments(actor)) return { contact: sql<boolean>`true`, lead: sql<boolean>`true` };
  return {
    contact: sql<boolean>`exists (select 1 from leads vl where vl.contact_id = ${appointments.contactId}
      and vl.organization_id = ${actor.organizationId} and vl.assigned_to_id = ${actor.id})`,
    lead: sql<boolean>`coalesce(${leads.assignedToId} = ${actor.id}, false)`,
  };
}

const baseColumns = (actor: AgendaActor) => {
  const v = visibility(actor);
  return {
    id: appointments.id,
    type: appointments.type,
    status: appointments.status,
    title: appointments.title,
    startsAt: appointments.startsAt,
    endsAt: appointments.endsAt,
    location: appointments.location,
    assignedToId: appointments.assignedToId,
    assigneeName: assignee.fullName,
    syncStatus: appointments.syncStatus,
    contactId: appointments.contactId,
    contactFirst: contacts.firstName,
    contactLast: contacts.lastName,
    leadId: appointments.leadId,
    leadProvider: healthProviders.name,
    contactVisible: v.contact,
    leadVisible: v.lead,
  };
};

type BaseRow = {
  id: string; type: string; status: string; title: string; startsAt: Date; endsAt: Date; location: string | null;
  assignedToId: string; assigneeName: string | null; syncStatus: string; contactId: string | null; contactFirst: string | null;
  contactLast: string | null; leadId: string | null; leadProvider: string | null;
  contactVisible: boolean; leadVisible: boolean;
};

function toItem(r: BaseRow): AppointmentListItem {
  return {
    id: r.id,
    type: r.type as AppointmentType,
    status: r.status as AppointmentStatus,
    title: r.title,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    location: r.location,
    assignedToId: r.assignedToId,
    assigneeName: r.assigneeName ?? "Sin nombre",
    syncStatus: r.syncStatus as SyncStatus,
    contact: !r.contactId ? null : r.contactVisible ? { id: r.contactId, label: displayName(r.contactFirst, r.contactLast) } : "hidden",
    lead: !r.leadId ? null : r.leadVisible ? { id: r.leadId, label: `Oportunidad${r.leadProvider ? ` ${r.leadProvider}` : ""} · ${r.leadId.slice(0, 8)}` } : "hidden",
  };
}

function selectBase(actor: AgendaActor) {
  return db
    .select(baseColumns(actor))
    .from(appointments)
    .innerJoin(assignee, eq(assignee.id, appointments.assignedToId))
    .leftJoin(contacts, eq(contacts.id, appointments.contactId))
    .leftJoin(leads, eq(leads.id, appointments.leadId))
    .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId));
}

export type AgendaFilters = {
  from: Date;
  to: Date;
  assignedToId?: string;
  types?: AppointmentType[];
  statuses?: AppointmentStatus[];
};

export async function listAppointments(actor: AgendaActor, f: AgendaFilters, limit = 500): Promise<AppointmentListItem[]> {
  const rows = await selectBase(actor)
    .where(
      and(
        appointmentScope(actor),
        lt(appointments.startsAt, f.to),
        gt(appointments.endsAt, f.from),
        f.assignedToId && UUID.test(f.assignedToId) ? eq(appointments.assignedToId, f.assignedToId) : undefined,
        f.types?.length ? inArray(appointments.type, f.types) : undefined,
        f.statuses?.length ? inArray(appointments.status, f.statuses) : undefined
      )
    )
    .orderBy(asc(appointments.startsAt), asc(appointments.id))
    .limit(limit);
  return rows.map(toItem);
}

/** Upcoming and past appointments linked to a contact or opportunity the viewer can see. */
export async function listLinkedAppointments(actor: AgendaActor, link: { contactId?: string; leadId?: string }, now: Date = new Date()) {
  const where = and(
    appointmentScope(actor),
    link.leadId ? eq(appointments.leadId, link.leadId) : link.contactId ? eq(appointments.contactId, link.contactId) : sql`false`
  );
  const [upcoming, past] = await Promise.all([
    selectBase(actor)
      .where(and(where, gte(appointments.endsAt, now), inArray(appointments.status, ["PROPOSED", "CONFIRMED"])))
      .orderBy(asc(appointments.startsAt))
      .limit(20),
    selectBase(actor)
      .where(and(where, or(lt(appointments.endsAt, now), inArray(appointments.status, ["DONE", "NO_SHOW", "CANCELLED"]))))
      .orderBy(desc(appointments.startsAt))
      .limit(20),
  ]);
  return { upcoming: upcoming.map(toItem), past: past.map(toItem) };
}

export type AppointmentDetail = AppointmentListItem & {
  version: number;
  notes: string | null;
  outcome: string | null;
  nextStep: string | null;
  outcomeBy: string | null;
  outcomeAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  cancelSource: string | null;
  syncError: string | null;
  task: { id: string; title: string; status: string } | "hidden" | null;
  transitions: AppointmentStatus[];
  canReassign: boolean;
  history: { id: string; type: string; description: string | null; actor: string | null; createdAt: Date }[];
};

export async function getAppointmentDetail(actor: AgendaActor, id: string, now: Date = new Date()): Promise<AppointmentDetail> {
  if (!UUID.test(id)) throw new AgendaAccessError();
  const [base] = await selectBase(actor).where(and(eq(appointments.id, id), appointmentScope(actor)));
  if (!base) throw new AgendaAccessError();
  const [r] = await db.select().from(appointments).where(eq(appointments.id, id));
  const names = new Map(
    (await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, [r.createdById, r.outcomeById ?? r.createdById]))).map((u) => [u.id, u.fullName])
  );

  const [task] = r.taskId
    ? await db.select({ id: tasks.id, title: tasks.title, status: tasks.status, assignedToId: tasks.assignedToId }).from(tasks).where(eq(tasks.id, r.taskId))
    : [];
  const historyRows = await db
    .select({ id: activities.id, type: activities.type, description: activities.description, actor: users.fullName, createdAt: activities.createdAt })
    .from(activities)
    .leftJoin(users, eq(users.id, activities.actorUserId))
    .where(and(eq(activities.organizationId, actor.organizationId), sql`${activities.metadata} ? 'appointmentId'`, sql`${activities.metadata}->>'appointmentId' = ${id}`))
    .orderBy(desc(activities.createdAt))
    .limit(100);

  const item = toItem(base);
  return {
    ...item,
    version: r.version,
    notes: r.notes,
    outcome: r.outcome,
    nextStep: r.nextStep,
    outcomeBy: r.outcomeById ? (names.get(r.outcomeById) ?? null) : null,
    outcomeAt: r.outcomeAt,
    createdBy: names.get(r.createdById) ?? "Sin nombre",
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    cancelSource: r.cancelSource,
    syncError: r.syncError,
    task: !task ? null : managesAllAppointments(actor) || task.assignedToId === actor.id ? { id: task.id, title: task.title, status: task.status } : "hidden",
    transitions: allowedTransitions(item.status, item.startsAt, now),
    canReassign: canAssignTaskToOthers(actor.role),
    history: historyRows,
  };
}

export type FormOptions = {
  assignees: { id: string; fullName: string }[];
  contact: { id: string; label: string } | null;
  leads: { id: string; label: string }[];
  tasks: { id: string; label: string; leadId: string | null }[];
};

/** Options for the appointment form, each list already filtered by the viewer's scopes. */
export async function appointmentFormOptions(actor: AgendaActor, contactId: string | null): Promise<FormOptions> {
  const assignees = canAssignTaskToOthers(actor.role)
    ? await listAssignableUsers(db, actor.organizationId)
    : await db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.id, actor.id));
  if (!contactId) return { assignees, contact: null, leads: [], tasks: [] };
  const contact = await getContact(actor, contactId);
  const leadRows = await db
    .select({ id: leads.id, stage: leads.stage, createdAt: leads.createdAt, provider: healthProviders.name })
    .from(leads)
    .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId))
    .where(and(eq(leads.contactId, contactId), leadScope(actor)))
    .orderBy(desc(leads.createdAt));
  const [taskRows] = await Promise.all([
    leadRows.length
      ? db
          .select({ id: tasks.id, title: tasks.title, leadId: tasks.leadId, dueAt: tasks.dueAt })
          .from(tasks)
          .where(
            and(
              eq(tasks.organizationId, actor.organizationId),
              inArray(tasks.leadId, leadRows.map((l) => l.id)),
              inArray(tasks.status, ["PENDING", "IN_PROGRESS"]),
              managesAllAppointments(actor) ? undefined : eq(tasks.assignedToId, actor.id)
            )
          )
          .orderBy(asc(tasks.dueAt))
          .limit(50)
      : Promise.resolve([]),
  ]);
  return {
    assignees,
    contact: { id: contact.id, label: displayName(contact.firstName, contact.lastName) },
    leads: leadRows.map((l) => ({ id: l.id, label: `${l.provider ? `${l.provider} · ` : ""}${l.id.slice(0, 8)}` })),
    tasks: taskRows.map((t) => ({ id: t.id, label: t.title, leadId: t.leadId })),
  };
}

export type GoogleAvailability = "FREE" | "BUSY" | "UNKNOWN" | "NOT_CONNECTED" | "NOT_SHARED" | "NOT_CONFIGURED";

export type Availability = {
  crmOverlaps: { id: string; type: AppointmentType; status: AppointmentStatus; startsAt: Date; endsAt: Date }[];
  google: GoogleAvailability;
};

/**
 * Warning only, not a reservation. Google free/busy is used only if the
 * responsible opted in; it never reveals event details, just busy or free.
 */
export async function checkAvailability(
  actor: AgendaActor,
  input: { appointmentId: string },
  deps: GoogleDeps | null
): Promise<Availability> {
  if (!UUID.test(input.appointmentId)) throw new AgendaAccessError();
  const [a] = await db
    .select({ id: appointments.id, assignedToId: appointments.assignedToId, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments)
    .where(and(eq(appointments.id, input.appointmentId), appointmentScope(actor)));
  if (!a) throw new AgendaAccessError();
  const crmOverlaps = await db
    .select({ id: appointments.id, type: appointments.type, status: appointments.status, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.organizationId, actor.organizationId),
        eq(appointments.assignedToId, a.assignedToId),
        ne(appointments.id, a.id),
        inArray(appointments.status, ["PROPOSED", "CONFIRMED"]),
        lt(appointments.startsAt, a.endsAt),
        gt(appointments.endsAt, a.startsAt)
      )
    )
    .orderBy(asc(appointments.startsAt))
    .limit(10);
  let google: GoogleAvailability = "NOT_CONFIGURED";
  if (deps) {
    const [conn] = await db.select().from(gcc).where(and(eq(gcc.userId, a.assignedToId), eq(gcc.organizationId, actor.organizationId)));
    if (!conn || conn.status !== "ACTIVE" || !conn.googleEmail) google = "NOT_CONNECTED";
    else if (!conn.freeBusyEnabled || !grantedScopes(conn.scopes).has(SCOPE_FREEBUSY)) google = "NOT_SHARED";
    else {
      try {
        const token = await accessTokenFor(db, deps, conn);
        const res = await deps.api.freeBusy(token, {
          timeMin: a.startsAt.toISOString(),
          timeMax: a.endsAt.toISOString(),
          timeZone: APP_TIME_ZONE,
          calendarId: conn.googleEmail,
        });
        google = res.errors.length ? "UNKNOWN" : res.busy.length ? "BUSY" : "FREE";
      } catch {
        google = "UNKNOWN";
      }
    }
  }
  return {
    crmOverlaps: crmOverlaps.map((o) => ({ ...o, type: o.type as AppointmentType, status: o.status as AppointmentStatus })),
    google,
  };
}

/** For the connection page of coordination: who has Google connected (no tokens, no calendars). */
export async function teamConnectionStatus(actor: AgendaActor) {
  if (!managesAllAppointments(actor)) return [];
  return db
    .select({ userId: users.id, fullName: users.fullName, status: gcc.status })
    .from(users)
    .leftJoin(gcc, eq(gcc.userId, users.id))
    .where(and(eq(users.organizationId, actor.organizationId), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));
}