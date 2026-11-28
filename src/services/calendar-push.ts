/**
 * CRM → Google: converges one outbox row to its desired state. Rows are
 * claimed with an expiring lock (a crashed worker never blocks them forever)
 * and released with compare-and-set on the appointment version.
 */
import { and, eq, inArray, isNull, lt, lte, or } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { appointmentCalendarEvents as ace, appointments, googleCalendarConnections as gcc } from "@/db/agenda";
import { MAX_DURATION_MINUTES, type AppointmentStatus, type AppointmentType } from "@/features/agenda/domain";
import { buildEventBody, changedInGoogle, commitmentKey, readRemote, replaceManagedFields } from "@/features/agenda/google-event";
import { GoogleApiError, type GoogleEvent } from "@/integrations/google-calendar/types";
import { formatDateTime } from "@/lib/datetime";
import { logger } from "@/lib/logger";
import { logActivity } from "@/services/activities";
import { recomputeSyncStatus } from "@/services/calendar-plan";
import {
  accessTokenFor,
  CalendarMissing,
  CredentialsUnreadable,
  describeGoogleError,
  forgetAccessToken,
  markCalendarMissing,
  markNeedsReconnect,
  nowOf,
  ReconnectRequired,
  type ConnectionRow,
  type GoogleDeps,
} from "@/services/google-access";

const ROW_LOCK_MS = 2 * 60_000;
const MAX_ATTEMPTS = 10;
const CREDENTIALS_RETRY_MS = 5 * 60_000;

type EventRow = typeof ace.$inferSelect;

/** Claims due rows of active connections. Expired locks are reclaimed. */
export async function claimRows(db: Database, now: Date, limit: number, appointmentId?: string): Promise<EventRow[]> {
  const lockUntil = new Date(now.getTime() + ROW_LOCK_MS);
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: ace.id })
      .from(ace)
      .innerJoin(gcc, eq(gcc.id, ace.connectionId))
      .where(
        and(
          eq(ace.state, "PENDING"),
          lte(ace.nextAttemptAt, now),
          or(isNull(ace.lockedUntil), lt(ace.lockedUntil, now)),
          eq(gcc.status, "ACTIVE"),
          // Deletions still run while the calendar is missing (they resolve as already gone).
          or(eq(gcc.calendarState, "OK"), eq(ace.desired, "ABSENT")),
          appointmentId ? eq(ace.appointmentId, appointmentId) : undefined
        )
      )
      .orderBy(ace.nextAttemptAt)
      .limit(limit)
      .for("update", { of: ace, skipLocked: true });
    if (!due.length) return [];
    return tx
      .update(ace)
      .set({ lockedUntil: lockUntil })
      .where(inArray(ace.id, due.map((r) => r.id)))
      .returning();
  });
}

export type PushOutcome = "SYNCED" | "REMOVED" | "REQUEUED" | "RETRY" | "ERROR" | "RECONNECT" | "CALENDAR_MISSING" | "UNSUPPORTED" | "CREDENTIALS";

type ApptSnapshot = {
  id: string;
  organizationId: string;
  type: AppointmentType;
  status: AppointmentStatus;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  version: number;
};

async function release(db: DbClient, rowId: string, set: Partial<EventRow>, appointmentId: string) {
  await db.update(ace).set({ ...set, lockedUntil: null, updatedAt: new Date() }).where(eq(ace.id, rowId));
  await recomputeSyncStatus(db, appointmentId);
}

function backoffMs(attempts: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

export async function pushRow(db: Database, deps: GoogleDeps, row: EventRow): Promise<PushOutcome> {
  const now = nowOf(deps);
  const [conn] = await db.select().from(gcc).where(eq(gcc.id, row.connectionId));
  const [appt] = await db
    .select({
      id: appointments.id,
      organizationId: appointments.organizationId,
      type: appointments.type,
      status: appointments.status,
      title: appointments.title,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      location: appointments.location,
      version: appointments.version,
    })
    .from(appointments)
    .where(eq(appointments.id, row.appointmentId));
  if (!conn || !appt) return "ERROR";
  const snapshot = appt as ApptSnapshot;
  try {
    const token = await accessTokenFor(db, deps, conn);
    if (row.desired === "ABSENT") return await removeEvent(db, deps, conn, row, token);
    return await upsertEvent(db, deps, conn, row, snapshot, token);
  } catch (err) {
    if (err instanceof ReconnectRequired) {
      await release(db, row.id, {}, row.appointmentId);
      return "RECONNECT";
    }
    if (err instanceof CredentialsUnreadable) {
      // Not Google's fault and not the appointment's: no attempt is consumed, so it never ends in ERROR on its own.
      await release(db, row.id, { nextAttemptAt: new Date(now.getTime() + CREDENTIALS_RETRY_MS) }, row.appointmentId);
      return "CREDENTIALS";
    }
    if (err instanceof CalendarMissing) {
      await markCalendarMissing(db, conn.id, now);
      await release(db, row.id, {}, row.appointmentId);
      return "CALENDAR_MISSING";
    }
    if (err instanceof GoogleApiError && err.kind === "SCOPE") {
      await markNeedsReconnect(db, conn.id, "Se quitó el permiso de calendario en Google. Hay que reconectar.", now);
      await release(db, row.id, {}, row.appointmentId);
      return "RECONNECT";
    }
    if (err instanceof GoogleApiError && err.kind === "AUTH") await forgetAccessToken(db, conn.id);
    const attempts = row.attempts + 1;
    const retryable = err instanceof GoogleApiError ? err.retryable || err.kind === "AUTH" : false;
    const message = describeGoogleError(err);
    logger.warn("calendar.push_failed", {
      rowId: row.id,
      kind: err instanceof GoogleApiError ? err.kind : "UNKNOWN",
      status: err instanceof GoogleApiError ? err.status : 0,
      attempts,
    });
    if (retryable && attempts < MAX_ATTEMPTS) {
      await release(db, row.id, { attempts, lastError: message, nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) }, row.appointmentId);
      return "RETRY";
    }
    await release(db, row.id, { attempts, lastError: message, state: "ERROR" }, row.appointmentId);
    return "ERROR";
  }
}

async function calendarExists(deps: GoogleDeps, token: string, calendarId: string): Promise<boolean> {
  try {
    await deps.api.getCalendar(token, calendarId);
    return true;
  } catch (err) {
    if (err instanceof GoogleApiError && (err.kind === "NOT_FOUND" || err.kind === "GONE")) return false;
    throw err;
  }
}

async function removeEvent(db: Database, deps: GoogleDeps, conn: ConnectionRow, row: EventRow, token: string): Promise<PushOutcome> {
  const calendarId = row.calendarId ?? conn.calendarId;
  if (calendarId) {
    try {
      await deps.api.deleteEvent(token, calendarId, row.eventId);
    } catch (err) {
      if (!(err instanceof GoogleApiError && (err.kind === "NOT_FOUND" || err.kind === "GONE"))) throw err;
    }
  }
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(ace).where(eq(ace.id, row.id)).for("update");
    const done = current?.desired === "ABSENT";
    await release(tx, row.id, done ? { state: "REMOVED", etag: null, attempts: 0, lastError: null } : {}, row.appointmentId);
    return done ? "REMOVED" : "REQUEUED";
  });
}

async function upsertEvent(
  db: Database,
  deps: GoogleDeps,
  conn: ConnectionRow,
  row: EventRow,
  appt: ApptSnapshot,
  token: string
): Promise<PushOutcome> {
  const calendarId = conn.calendarId!;
  // Read-modify-write: only CRM-managed fields change, If-Match guards the gap between read and write.
  const replace = (remote: GoogleEvent) =>
    deps.api.updateEvent(token, calendarId, row.eventId, replaceManagedFields(remote, appt), remote.etag);
  const insert = async (): Promise<GoogleEvent> => {
    try {
      return await deps.api.insertEvent(token, calendarId, buildEventBody(appt, deps.config.appUrl, row.eventId));
    } catch (err) {
      if (err instanceof GoogleApiError && err.kind === "CONFLICT") {
        // Our deterministic id already exists (lost response, or a deleted event): take it over.
        return replace(await deps.api.getEvent(token, calendarId, row.eventId));
      }
      if (err instanceof GoogleApiError && err.kind === "NOT_FOUND" && !(await calendarExists(deps, token, calendarId))) {
        throw new CalendarMissing();
      }
      throw err;
    }
  };

  let event: GoogleEvent | null = null;
  // calendarId is stored after the first successful push (and cleared when the calendar is recreated).
  if (row.calendarId !== calendarId) {
    event = await insert();
  } else {
    // A null etag means the user asked to restore the CRM version over Google's: no conflict check.
    let known = row.etag;
    let baseline = row.syncedCommitment;
    for (let attempt = 1; !event; attempt++) {
      let remote: GoogleEvent;
      try {
        remote = await deps.api.getEvent(token, calendarId, row.eventId);
      } catch (err) {
        if (!(err instanceof GoogleApiError && (err.kind === "NOT_FOUND" || err.kind === "GONE"))) throw err;
        if (!(await calendarExists(deps, token, calendarId))) throw new CalendarMissing();
        event = await insert();
        break;
      }
      const read = readRemote(remote, MAX_DURATION_MINUTES);
      if (known && remote.etag !== known) {
        if (read.kind === "unsupported" && read.reason !== "INVALID") {
          await markUnsupported(db, row, appt, remote, read.reason);
          return "UNSUPPORTED";
        }
        if (read.kind === "cancelled" || (read.kind === "timed" && changedInGoogle(read, baseline, appt))) {
          await logDiscarded(db, appt, read.kind === "timed" ? read : null, "la cita tenía cambios en el CRM pendientes de enviar.");
        }
      }
      known = remote.etag ?? null;
      if (read.kind === "timed") baseline = commitmentKey(read);
      try {
        event = await replace(remote);
      } catch (err) {
        // Edited in Google between our read and write: read again instead of overwriting.
        if (!(err instanceof GoogleApiError && err.kind === "PRECONDITION") || attempt >= 3) throw err;
      }
    }
  }

  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(ace).where(eq(ace.id, row.id)).for("update");
    const [fresh] = await tx.select({ version: appointments.version }).from(appointments).where(eq(appointments.id, appt.id)).for("update");
    const upToDate = current?.desired === "PRESENT" && fresh?.version === appt.version;
    await release(
      tx,
      row.id,
      {
        etag: event.etag ?? null,
        syncedCommitment: commitmentKey(appt),
        calendarId,
        pushedVersion: appt.version,
        attempts: 0,
        lastError: null,
        state: upToDate ? "SYNCED" : "PENDING",
        nextAttemptAt: new Date(),
      },
      appt.id
    );
    return upToDate ? "SYNCED" : "REQUEUED";
  });
}

const UNSUPPORTED_TEXT = {
  RECURRING: "se convirtió en un evento recurrente",
  ALL_DAY: "se convirtió en un evento de día completo",
} as const;

export async function markUnsupported(
  db: DbClient,
  row: Pick<EventRow, "id" | "appointmentId" | "state">,
  appt: { id: string; organizationId: string },
  remote: GoogleEvent,
  reason: "RECURRING" | "ALL_DAY"
): Promise<void> {
  await db
    .update(ace)
    .set({ state: "UNSUPPORTED", etag: remote.etag ?? null, lockedUntil: null, lastError: reason, updatedAt: new Date() })
    .where(eq(ace.id, row.id));
  if (row.state !== "UNSUPPORTED") {
    await logActivity(db, {
      organizationId: appt.organizationId,
      type: "appointment_google_unsupported",
      description: `En Google Calendar el evento ${UNSUPPORTED_TEXT[reason]}. La cita del CRM no se modificó y deja de sincronizarse hasta restaurarla.`,
      metadata: { appointmentId: appt.id, reason },
    });
  }
  await recomputeSyncStatus(db, appt.id);
}

export async function logDiscarded(
  db: DbClient,
  appt: { id: string; organizationId: string },
  remote: { title: string; startsAt: Date; endsAt: Date; location: string | null } | null,
  why: string
): Promise<void> {
  const detail = remote ? ` Google tenía: «${remote.title}», ${formatDateTime(remote.startsAt)}–${formatDateTime(remote.endsAt).split(", ")[1]}${remote.location ? `, ${remote.location}` : ""}.` : "";
  await logActivity(db, {
    organizationId: appt.organizationId,
    type: "appointment_google_conflict",
    description: `Cambio de Google Calendar descartado: ${why}${detail}`,
    metadata: {
      appointmentId: appt.id,
      discarded: remote
        ? { title: remote.title, startsAt: remote.startsAt.toISOString(), endsAt: remote.endsAt.toISOString(), location: remote.location }
        : { cancelled: true },
    },
  });
}