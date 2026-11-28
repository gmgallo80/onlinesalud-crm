/**
 * Desired Google state of an appointment. Runs inside the same transaction as
 * every appointment write, so the outbox (`appointment_calendar_events`) never
 * diverges from the CRM record. Network calls happen later, in the worker.
 */
import { and, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import { appointmentCalendarEvents as ace, appointments, googleCalendarConnections as gcc } from "@/db/agenda";
import { belongsInCalendar, type AppointmentStatus, type SyncStatus } from "@/features/agenda/domain";
import { calendarEventId } from "@/features/agenda/google-event";

export type PlannedAppointment = {
  id: string;
  organizationId: string;
  status: AppointmentStatus;
  assignedToId: string;
  version: number;
};

export async function planCalendarSync(tx: DbClient, appt: PlannedAppointment, now: Date): Promise<SyncStatus> {
  const rows = await tx.select().from(ace).where(eq(ace.appointmentId, appt.id)).for("update");
  const [conn] = belongsInCalendar(appt.status)
    ? await tx.select().from(gcc).where(and(eq(gcc.userId, appt.assignedToId), eq(gcc.organizationId, appt.organizationId)))
    : [];
  const requeue = { state: "PENDING", attempts: 0, nextAttemptAt: now, lastError: null, updatedAt: now } as const;

  for (const row of rows) {
    if (row.connectionId === conn?.id) {
      if (row.desired === "PRESENT" && row.state !== "REMOVED" && row.pushedVersion >= appt.version) continue;
      // An event turned recurring/all-day in Google is never overwritten silently:
      // it stays UNSUPPORTED until someone explicitly restores it from the CRM.
      const state = row.state === "UNSUPPORTED" && row.desired === "PRESENT" ? "UNSUPPORTED" : "PENDING";
      await tx.update(ace).set({ ...requeue, desired: "PRESENT", state }).where(eq(ace.id, row.id));
    } else if (row.desired === "PRESENT" || row.state !== "REMOVED") {
      await tx.update(ace).set({ ...requeue, desired: "ABSENT" }).where(eq(ace.id, row.id));
    }
  }
  // DONE / NO_SHOW keep an existing event up to date but never create one. A
  // deliberate disconnect means "CRM only" for new work; existing links wait
  // for the reconnect.
  if (conn && conn.status !== "DISCONNECTED" && appt.status === "CONFIRMED" && !rows.some((r) => r.connectionId === conn.id)) {
    await tx.insert(ace).values({
      organizationId: appt.organizationId,
      appointmentId: appt.id,
      connectionId: conn.id,
      eventId: calendarEventId(appt.id, conn.id),
      desired: "PRESENT",
      ...requeue,
    });
  }
  return recomputeSyncStatus(tx, appt.id);
}

/** Stored as the connection's last error while its tokens cannot be decrypted locally. */
export const CREDENTIALS_UNREADABLE_MESSAGE =
  "El servidor no pudo leer las credenciales de Google guardadas (error de configuración del servidor). No hace falta reconectar: se reintenta solo cuando se corrija.";

const ERROR_TEXT: Record<string, string> = {
  NEEDS_RECONNECT: "El responsable tiene que reconectar Google Calendar.",
  UNSUPPORTED: "El evento se convirtió en recurrente o de día completo en Google. No se sincroniza hasta restaurarlo desde el CRM.",
};

/** Derives the visible sync state from the outbox rows. */
export async function recomputeSyncStatus(tx: DbClient, appointmentId: string): Promise<SyncStatus> {
  const [a] = await tx.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, appointmentId));
  if (!a) return "LOCAL_ONLY";
  const rows = await tx
    .select({ desired: ace.desired, state: ace.state, lastError: ace.lastError, connStatus: gcc.status, calendarState: gcc.calendarState, connError: gcc.lastError })
    .from(ace)
    .innerJoin(gcc, eq(gcc.id, ace.connectionId))
    .where(eq(ace.appointmentId, appointmentId));
  const live = rows.filter((r) => r.state !== "REMOVED");
  const blocked = (r: (typeof rows)[number]) => r.connStatus !== "ACTIVE" || r.calendarState === "MISSING";
  let status: SyncStatus;
  let error: string | null = null;
  const errored = live.find((r) => r.state === "ERROR");
  if (live.some((r) => r.state === "UNSUPPORTED" && r.desired === "PRESENT")) status = "UNSUPPORTED";
  else if (errored) {
    status = "ERROR";
    error = errored.lastError;
  } else if (live.some((r) => r.state === "PENDING" && !blocked(r) && r.connError === CREDENTIALS_UNREADABLE_MESSAGE)) {
    // Shown as an error, but the row stays PENDING: it retries on its own once the key is fixed.
    status = "ERROR";
    error = CREDENTIALS_UNREADABLE_MESSAGE;
  } else if (live.some((r) => r.state === "PENDING" && blocked(r))) status = "NEEDS_RECONNECT";
  else if (live.some((r) => r.state === "PENDING")) status = "PENDING";
  else if (rows.some((r) => r.desired === "PRESENT" && r.state === "SYNCED")) status = "SYNCED";
  else if (a.status === "CANCELLED" && rows.length) status = "SYNCED";
  else status = "LOCAL_ONLY";
  error ??= ERROR_TEXT[status] ?? null;
  await tx.update(appointments).set({ syncStatus: status, syncError: error }).where(eq(appointments.id, appointmentId));
  return status;
}
