/**
 * Commercial agenda: writes. Permission model (server-side, never the UI):
 *
 * - Coordination (manage_all_leads: ADMIN, MANAGER, CONTACT_MANAGER) sees and
 *   manages every appointment of the organization.
 * - AGENT sees and manages only appointments assigned to them, and can only
 *   link contacts / opportunities / tasks they can already see.
 * - Changing the responsible requires assign_tasks.
 * - Participating in an appointment never widens access to contacts or
 *   opportunities: links are re-checked against the existing scopes.
 * - Every write locks the appointment and checks `version` (optimistic lock):
 *   concurrent edits (another person or Google) are rejected, not merged.
 */
import { and, eq, sql } from "drizzle-orm";

import { db as defaultDb, type Database, type DbClient } from "@/db";
import { appointmentCalendarEvents as ace, appointments } from "@/db/agenda";
import { leads, tasks, users } from "@/db/schema";
import {
  allowedTransitions,
  createAppointmentInput,
  firstError,
  isClosed,
  KEEP_LINK,
  outcomeInput,
  resolveTimeRange,
  statusInput,
  STATUS_LABELS,
  TYPE_LABELS,
  updateAppointmentInput,
  type AppointmentFields,
  type AppointmentStatus,
  type AppointmentType,
} from "@/features/agenda/domain";
import { canAssignTaskToOthers, canViewAllLeads } from "@/lib/auth/policies";
import { formatDateTime } from "@/lib/datetime";
import { logActivity } from "@/services/activities";
import { planCalendarSync, recomputeSyncStatus } from "@/services/calendar-plan";
import { ContactAccessError, getContact, leadScope, UUID, type ContactViewer } from "@/services/contact-workspace";

export type AgendaActor = ContactViewer;

export class AgendaAccessError extends Error {
  constructor(message = "No tenés acceso a esta cita.") {
    super(message);
    this.name = "AgendaAccessError";
  }
}
/** Messages are safe to show to the user. */
export class AgendaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgendaValidationError";
  }
}
export class AgendaConflictError extends Error {
  constructor() {
    super("La cita cambió mientras la editabas (otra persona o Google Calendar). Recargá la página y revisá los datos.");
    this.name = "AgendaConflictError";
  }
}

export const managesAllAppointments = (actor: Pick<AgendaActor, "role">) => canViewAllLeads(actor.role);

export function appointmentScope(actor: AgendaActor) {
  return and(
    eq(appointments.organizationId, actor.organizationId),
    managesAllAppointments(actor) ? undefined : eq(appointments.assignedToId, actor.id)
  );
}

type AppointmentRow = typeof appointments.$inferSelect;

/** Re-reads the actor inside the transaction: deactivated or demoted users lose access at once. */
async function assertActor(tx: DbClient, actor: AgendaActor) {
  const [current] = await tx
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, actor.id), eq(users.organizationId, actor.organizationId), eq(users.isActive, true)))
    .for("share");
  if (!current || current.role !== actor.role) throw new AgendaAccessError();
}

async function lockOwn(tx: DbClient, actor: AgendaActor, id: string): Promise<AppointmentRow> {
  if (!UUID.test(id)) throw new AgendaAccessError();
  await assertActor(tx, actor);
  const [row] = await tx.select().from(appointments).where(and(eq(appointments.id, id), appointmentScope(actor))).for("update");
  if (!row) throw new AgendaAccessError();
  return row;
}

async function resolveAssignee(tx: DbClient, actor: AgendaActor, requested: string | undefined, current: string | null): Promise<string> {
  const target = requested ?? current ?? actor.id;
  if (target === current) return target;
  if (current === null && target === actor.id) return target;
  if (!canAssignTaskToOthers(actor.role)) throw new AgendaAccessError("No podés asignar citas a otra persona.");
  const [u] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, target), eq(users.organizationId, actor.organizationId), eq(users.isActive, true)));
  if (!u) throw new AgendaValidationError("El responsable elegido no está disponible en este equipo.");
  return u.id;
}

type Links = {
  contactId: string | null;
  leadId: string | null;
  taskId: string | null;
};

const keep = (v: string | undefined) => v === KEEP_LINK;

/** Validates every link against the actor's existing scopes and their mutual coherence. */
async function resolveLinks(tx: DbClient, actor: AgendaActor, input: AppointmentFields, existing: AppointmentRow | null): Promise<Links> {
  let contactId = keep(input.contactId) ? (existing?.contactId ?? null) : (input.contactId ?? null);
  const leadId = keep(input.leadId) ? (existing?.leadId ?? null) : (input.leadId ?? null);
  const taskId = keep(input.taskId) ? (existing?.taskId ?? null) : (input.taskId ?? null);
  const leadChanged = leadId !== (existing?.leadId ?? null);

  let lead: { id: string; contactId: string; assignedToId: string | null } | undefined;
  if (leadId) {
    if (leadChanged) {
      [lead] = await tx
        .select({ id: leads.id, contactId: leads.contactId, assignedToId: leads.assignedToId })
        .from(leads)
        .where(and(eq(leads.id, leadId), leadScope(actor)))
        .for("share");
      if (!lead) throw new AgendaAccessError("No tenés acceso a esa oportunidad.");
    } else {
      [lead] = await tx
        .select({ id: leads.id, contactId: leads.contactId, assignedToId: leads.assignedToId })
        .from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.organizationId, actor.organizationId)));
    }
    if (!lead) throw new AgendaValidationError("La oportunidad vinculada ya no existe.");
    if (!contactId) {
      contactId = lead.contactId;
    } else if (lead.contactId !== contactId) {
      throw new AgendaValidationError("La oportunidad no pertenece al contacto elegido.");
    }
  }
  if (contactId && (contactId !== (existing?.contactId ?? null))) {
    try {
      await getContact(actor, contactId, tx);
    } catch (err) {
      if (err instanceof ContactAccessError) throw new AgendaAccessError("No tenés acceso a ese contacto.");
      throw err;
    }
  }

  const links: Links = { contactId, leadId, taskId: null };

  if (taskId) {
    const [t] = await tx
      .select({ id: tasks.id, leadId: tasks.leadId, assignedToId: tasks.assignedToId })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.organizationId, actor.organizationId)));
    const visible = t && (taskId === existing?.taskId || managesAllAppointments(actor) || t.assignedToId === actor.id);
    if (!t || !visible) throw new AgendaAccessError("No tenés acceso a esa tarea.");
    if (t.leadId && t.leadId !== leadId) throw new AgendaValidationError("La tarea pertenece a otra oportunidad.");
    links.taskId = t.id;
  }
  return links;
}

function describeWhen(startsAt: Date, endsAt: Date) {
  return `${formatDateTime(startsAt)}–${formatDateTime(endsAt).split(", ")[1]}`;
}

async function history(tx: DbClient, actor: AgendaActor, appointmentId: string, type: string, description: string, extra: Record<string, unknown> = {}) {
  await logActivity(tx, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    type,
    description,
    metadata: { appointmentId, ...extra },
  });
}

export type CreateResult = { id: string; created: boolean };

export async function createAppointment(actor: AgendaActor, raw: unknown, now: Date = new Date(), db: Database = defaultDb): Promise<CreateResult> {
  const parsed = createAppointmentInput.safeParse(raw);
  if (!parsed.success) throw new AgendaValidationError(firstError(parsed.error));
  const input = parsed.data;
  const time = resolveTimeRange(input);
  if (!time.ok) throw new AgendaValidationError(time.error);

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.requestId}, 0))`);
    const [dup] = await tx.select({ id: appointments.id, organizationId: appointments.organizationId, createdById: appointments.createdById }).from(appointments).where(eq(appointments.id, input.requestId));
    if (dup) {
      // Double click / retry of the same form submission.
      if (dup.organizationId === actor.organizationId && dup.createdById === actor.id) return { id: dup.id, created: false };
      throw new AgendaAccessError();
    }
    await assertActor(tx, actor);
    const assignedToId = await resolveAssignee(tx, actor, input.assignedToId, null);
    const links = await resolveLinks(tx, actor, input, null);
    const [row] = await tx
      .insert(appointments)
      .values({
        id: input.requestId,
        organizationId: actor.organizationId,
        type: input.type,
        status: "PROPOSED",
        title: input.title,
        startsAt: time.range.startsAt,
        endsAt: time.range.endsAt,
        location: input.location ?? null,
        notes: input.notes ?? null,
        assignedToId,
        createdById: actor.id,
        updatedById: actor.id,
        ...links,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: appointments.id });
    if (!row) return { id: input.requestId, created: false };
    await history(tx, actor, row.id, "appointment_created", `${TYPE_LABELS[input.type]} propuesta para ${describeWhen(time.range.startsAt, time.range.endsAt)}.`);
    await planCalendarSync(tx, { id: row.id, organizationId: actor.organizationId, status: "PROPOSED", assignedToId, version: 1 }, now);
    return { id: row.id, created: true };
  });
}

export async function updateAppointment(actor: AgendaActor, id: string, raw: unknown, now: Date = new Date(), db: Database = defaultDb): Promise<void> {
  const parsed = updateAppointmentInput.safeParse(raw);
  if (!parsed.success) throw new AgendaValidationError(firstError(parsed.error));
  const input = parsed.data;
  const time = resolveTimeRange(input);
  if (!time.ok) throw new AgendaValidationError(time.error);

  await db.transaction(async (tx) => {
    const a = await lockOwn(tx, actor, id);
    if (a.version !== input.version) throw new AgendaConflictError();
    if (isClosed(a.status as AppointmentStatus)) {
      throw new AgendaValidationError("Una cita realizada, ausente o cancelada no se modifica. Registrá el resultado o creá una nueva cita.");
    }
    const assignedToId = await resolveAssignee(tx, actor, input.assignedToId, a.assignedToId);
    const links = await resolveLinks(tx, actor, input, a);
    const changes: string[] = [];
    if (a.startsAt.getTime() !== time.range.startsAt.getTime() || a.endsAt.getTime() !== time.range.endsAt.getTime()) {
      changes.push(`reprogramada de ${describeWhen(a.startsAt, a.endsAt)} a ${describeWhen(time.range.startsAt, time.range.endsAt)}`);
    }
    if (a.title !== input.title) changes.push("título");
    if (a.type !== input.type) changes.push(`tipo ${TYPE_LABELS[a.type as AppointmentType]} → ${TYPE_LABELS[input.type]}`);
    if ((a.location ?? null) !== (input.location ?? null)) changes.push("ubicación");
    if ((a.notes ?? null) !== (input.notes ?? null)) changes.push("observaciones");
    if (a.assignedToId !== assignedToId) changes.push("responsable");
    const linkKeys = ["contactId", "leadId", "taskId"] as const;
    if (linkKeys.some((k) => a[k] !== links[k])) changes.push("vínculos");
    if (!changes.length) return;
    const version = a.version + 1;
    await tx
      .update(appointments)
      .set({
        type: input.type,
        title: input.title,
        startsAt: time.range.startsAt,
        endsAt: time.range.endsAt,
        location: input.location ?? null,
        notes: input.notes ?? null,
        assignedToId,
        ...links,
        version,
        updatedById: actor.id,
        updatedAt: now,
      })
      .where(eq(appointments.id, a.id));
    const extra: Record<string, unknown> = {};
    if (a.assignedToId !== assignedToId) extra.assignee = { from: a.assignedToId, to: assignedToId };
    await history(tx, actor, a.id, "appointment_updated", `Cita actualizada: ${changes.join(", ")}.`, extra);
    await planCalendarSync(tx, { id: a.id, organizationId: a.organizationId, status: a.status as AppointmentStatus, assignedToId, version }, now);
  });
}

export async function changeAppointmentStatus(actor: AgendaActor, id: string, raw: unknown, now: Date = new Date(), db: Database = defaultDb): Promise<void> {
  const parsed = statusInput.safeParse(raw);
  if (!parsed.success) throw new AgendaValidationError(firstError(parsed.error));
  const { status, version: expected } = parsed.data;
  await db.transaction(async (tx) => {
    const a = await lockOwn(tx, actor, id);
    if (a.version !== expected) throw new AgendaConflictError();
    const from = a.status as AppointmentStatus;
    if (from === status) return;
    if (!allowedTransitions(from, a.startsAt, now).includes(status)) {
      throw new AgendaValidationError(
        status === "DONE" || status === "NO_SHOW"
          ? "Solo se puede marcar como realizada o ausente una cita confirmada cuyo horario ya comenzó."
          : `No se puede pasar de ${STATUS_LABELS[from]} a ${STATUS_LABELS[status]}.`
      );
    }
    const version = a.version + 1;
    await tx
      .update(appointments)
      .set({
        status,
        version,
        updatedById: actor.id,
        updatedAt: now,
        ...(status === "CANCELLED" ? { cancelledAt: now, cancelSource: "CRM" } : {}),
      })
      .where(eq(appointments.id, a.id));
    await history(tx, actor, a.id, "appointment_status", `Estado: ${STATUS_LABELS[from]} → ${STATUS_LABELS[status]}.`, { from, to: status });
    await planCalendarSync(tx, { id: a.id, organizationId: a.organizationId, status, assignedToId: a.assignedToId, version }, now);
  });
}

/** Outcome and next step are always written by a person, never by sync or automation. */
export async function recordAppointmentOutcome(actor: AgendaActor, id: string, raw: unknown, now: Date = new Date(), db: Database = defaultDb): Promise<void> {
  const parsed = outcomeInput.safeParse(raw);
  if (!parsed.success) throw new AgendaValidationError(firstError(parsed.error));
  const input = parsed.data;
  await db.transaction(async (tx) => {
    const a = await lockOwn(tx, actor, id);
    if (a.version !== input.version) throw new AgendaConflictError();
    if (a.status !== "DONE" && a.status !== "NO_SHOW") {
      throw new AgendaValidationError("El resultado se registra cuando la cita está realizada o ausente.");
    }
    await tx
      .update(appointments)
      .set({ outcome: input.outcome, nextStep: input.nextStep ?? null, outcomeById: actor.id, outcomeAt: now, version: a.version + 1, updatedById: actor.id, updatedAt: now })
      .where(eq(appointments.id, a.id));
    await history(tx, actor, a.id, "appointment_outcome", a.outcome ? "Resultado y próximo paso actualizados." : "Resultado y próximo paso registrados.");
  });
}

/** Explicit retry of a failed sync, or restoring an event Google turned recurring/all-day. */
export async function retryAppointmentSync(actor: AgendaActor, id: string, now: Date = new Date(), db: Database = defaultDb): Promise<void> {
  await db.transaction(async (tx) => {
    const a = await lockOwn(tx, actor, id);
    const rows = await tx.select().from(ace).where(eq(ace.appointmentId, a.id)).for("update");
    let touched = false;
    for (const r of rows) {
      if (r.state !== "ERROR" && r.state !== "UNSUPPORTED") continue;
      touched = true;
      await tx
        .update(ace)
        .set({
          state: "PENDING",
          attempts: 0,
          nextAttemptAt: now,
          lastError: null,
          // Restoring overwrites Google's recurring/all-day version on purpose.
          ...(r.state === "UNSUPPORTED" ? { etag: null } : {}),
          updatedAt: now,
        })
        .where(eq(ace.id, r.id));
    }
    if (!touched) return;
    await history(tx, actor, a.id, "appointment_sync_retry", "Sincronización con Google reintentada manualmente (el CRM prevalece).");
    await recomputeSyncStatus(tx, a.id);
  });
}

export function isAgendaUserError(err: unknown): err is AgendaAccessError | AgendaValidationError | AgendaConflictError {
  return err instanceof AgendaAccessError || err instanceof AgendaValidationError || err instanceof AgendaConflictError;
}
