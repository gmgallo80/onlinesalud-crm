/**
 * Google → CRM: incremental sync of each "Opciones de Salud CRM" calendar with sync
 * tokens (full resync on 410), plus push-channel renewal and the webhook
 * handler. Notifications only schedule a sync; polling remains the safety net
 * because Google does not guarantee delivery.
 */
import { and, eq, inArray, isNull, lt, lte, or } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { appointmentCalendarEvents as ace, appointments, googleCalendarConnections as gcc } from "@/db/agenda";
import { MAX_DURATION_MINUTES, type AppointmentStatus } from "@/features/agenda/domain";
import { changedInGoogle, commitmentKey, readRemote, sameCommitment } from "@/features/agenda/google-event";
import { randomToken, sameHash, sha256 } from "@/integrations/google-calendar/crypto";
import { GoogleApiError, type GoogleEvent } from "@/integrations/google-calendar/types";
import { formatDateTime } from "@/lib/datetime";
import { logger } from "@/lib/logger";
import { logActivity } from "@/services/activities";
import { recomputeSyncStatus } from "@/services/calendar-plan";
import { logDiscarded, markUnsupported } from "@/services/calendar-push";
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

const CONNECTION_LOCK_MS = 5 * 60_000;
const POLL_MS = 5 * 60_000;
const POLL_WITH_PUSH_MS = 30 * 60_000;
const CHANNEL_TTL_S = 7 * 24 * 3600;
const CHANNEL_RENEW_BEFORE_MS = 24 * 3600_000;
const MAX_PAGES = 40;

export type ApplyResult = "unlinked" | "ignored" | "echo" | "same" | "applied" | "cancelled" | "conflict" | "unsupported";

/** Applies one changed Google event to the CRM, within its own transaction. */
export async function applyRemoteEvent(db: Database, conn: Pick<ConnectionRow, "id">, event: GoogleEvent, now: Date): Promise<ApplyResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(ace).where(and(eq(ace.connectionId, conn.id), eq(ace.eventId, event.id))).for("update");
    // Personal events and events created directly in Google are never imported.
    if (!row) return "unlinked";
    if (row.desired === "ABSENT" || row.state === "REMOVED") return "ignored";
    if (event.etag && row.etag === event.etag) return "echo";
    const [a] = await tx.select().from(appointments).where(eq(appointments.id, row.appointmentId)).for("update");
    if (!a) return "ignored";
    const status = a.status as AppointmentStatus;
    const remote = readRemote(event, MAX_DURATION_MINUTES);
    const inFlight = !!row.lockedUntil && row.lockedUntil > now;
    const localPending = a.version > row.pushedVersion || inFlight;

    if (remote.kind === "unsupported" && remote.reason !== "INVALID") {
      await markUnsupported(tx, row, a, event, remote.reason);
      return "unsupported";
    }

    if (remote.kind === "cancelled") {
      if (status === "CONFIRMED" && !localPending) {
        const version = a.version + 1;
        await tx
          .update(appointments)
          .set({ status: "CANCELLED", cancelledAt: now, cancelSource: "GOOGLE", version, updatedAt: now })
          .where(eq(appointments.id, a.id));
        await tx
          .update(ace)
          .set({ desired: "ABSENT", state: "REMOVED", etag: null, pushedVersion: version, lastError: null, updatedAt: now })
          .where(eq(ace.id, row.id));
        await logActivity(tx, {
          organizationId: a.organizationId,
          type: "appointment_cancelled_google",
          description: "Cita cancelada desde Google Calendar (se eliminó el evento). El historial se conserva en el CRM.",
          metadata: { appointmentId: a.id, source: "GOOGLE" },
        });
      } else if (status === "DONE" || status === "NO_SHOW") {
        // Cleaning up a past event in Google never changes the commercial record.
        await tx.update(ace).set({ desired: "ABSENT", state: "REMOVED", etag: null, updatedAt: now }).where(eq(ace.id, row.id));
      } else {
        await tx
          .update(ace)
          .set({ state: "PENDING", etag: event.etag ?? row.etag, attempts: 0, nextAttemptAt: now, updatedAt: now })
          .where(eq(ace.id, row.id));
        await logDiscarded(tx, a, null, "la cancelación en Google coincidió con cambios del CRM, que tiene prioridad. El evento se restaurará.");
      }
      await recomputeSyncStatus(tx, a.id);
      return remote.kind;
    }

    if (remote.kind === "unsupported" || (remote.kind === "timed" && (status !== "CONFIRMED" || localPending))) {
      // The CRM wins: closed appointments are never rescheduled from Google and
      // concurrent CRM edits take precedence. Keeping Google's etag stops the push from reporting it twice.
      const reason =
        remote.kind === "unsupported"
          ? "el horario o el título del evento no son válidos para el CRM."
          : status !== "CONFIRMED"
            ? "la cita ya está cerrada en el CRM."
            : "la cita tenía cambios en el CRM pendientes de enviar.";
      if (remote.kind === "unsupported" || changedInGoogle(remote, row.syncedCommitment, a)) {
        await logDiscarded(tx, a, remote.kind === "timed" ? remote : null, reason);
        await tx
          .update(ace)
          .set({ state: "PENDING", etag: event.etag ?? row.etag, attempts: 0, nextAttemptAt: now, updatedAt: now })
          .where(eq(ace.id, row.id));
      } else {
        await tx.update(ace).set({ etag: event.etag ?? row.etag, updatedAt: now }).where(eq(ace.id, row.id));
      }
      await recomputeSyncStatus(tx, a.id);
      return "conflict";
    }

    if (sameCommitment(a, remote)) {
      await tx
        .update(ace)
        .set({ etag: event.etag ?? row.etag, syncedCommitment: commitmentKey(remote), updatedAt: now })
        .where(eq(ace.id, row.id));
      return "same";
    }

    const version = a.version + 1;
    await tx
      .update(appointments)
      .set({ title: remote.title, startsAt: remote.startsAt, endsAt: remote.endsAt, location: remote.location, version, updatedAt: now })
      .where(eq(appointments.id, a.id));
    await tx
      .update(ace)
      .set({ etag: event.etag ?? null, syncedCommitment: commitmentKey(remote), pushedVersion: version, state: "SYNCED", lastError: null, updatedAt: now })
      .where(eq(ace.id, row.id));
    const changes: string[] = [];
    if (a.startsAt.getTime() !== remote.startsAt.getTime() || a.endsAt.getTime() !== remote.endsAt.getTime()) {
      changes.push(`horario ${formatDateTime(a.startsAt)} → ${formatDateTime(remote.startsAt)}–${formatDateTime(remote.endsAt).split(", ")[1]}`);
    }
    if (a.title !== remote.title) changes.push(`título «${a.title}» → «${remote.title}»`);
    if ((a.location ?? "") !== (remote.location ?? "")) changes.push(`ubicación «${a.location ?? "sin ubicación"}» → «${remote.location ?? "sin ubicación"}»`);
    await logActivity(tx, {
      organizationId: a.organizationId,
      type: "appointment_updated_google",
      description: `Actualizada desde Google Calendar: ${changes.join("; ")}.`,
      metadata: {
        appointmentId: a.id,
        source: "GOOGLE",
        before: { title: a.title, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString(), location: a.location },
        after: { title: remote.title, startsAt: remote.startsAt.toISOString(), endsAt: remote.endsAt.toISOString(), location: remote.location },
      },
    });
    await recomputeSyncStatus(tx, a.id);
    return "applied";
  });
}

/** Claims connections whose incremental sync is due. */
export async function claimConnections(db: Database, now: Date, limit: number, connectionId?: string): Promise<ConnectionRow[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: gcc.id })
      .from(gcc)
      .where(
        and(
          eq(gcc.status, "ACTIVE"),
          eq(gcc.calendarState, "OK"),
          or(isNull(gcc.syncNextAt), lte(gcc.syncNextAt, now)),
          or(isNull(gcc.syncLockedUntil), lt(gcc.syncLockedUntil, now)),
          connectionId ? eq(gcc.id, connectionId) : undefined
        )
      )
      .orderBy(gcc.syncNextAt)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!due.length) return [];
    return tx
      .update(gcc)
      .set({ syncLockedUntil: new Date(now.getTime() + CONNECTION_LOCK_MS) })
      .where(inArray(gcc.id, due.map((c) => c.id)))
      .returning();
  });
}

export type PullOutcome = { status: "OK" | "RECONNECT" | "CALENDAR_MISSING" | "RETRY" | "CREDENTIALS"; applied: number; fullResync: boolean };

/**
 * Polling is the source of truth; push only brings the next pass forward. The
 * slower interval applies only while a channel is actually live, so a failed
 * watch or lost notifications never delay changes beyond POLL_WITH_PUSH_MS.
 */
export async function pullConnection(db: Database, deps: GoogleDeps, conn: ConnectionRow): Promise<PullOutcome> {
  const now = nowOf(deps);
  const counts: Record<string, number> = {};
  let fullResync = false;
  try {
    const token = await accessTokenFor(db, deps, conn);
    let syncToken = conn.syncToken ?? undefined;
    let pageToken: string | undefined;
    let nextSyncToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      let result;
      try {
        result = await deps.api.listEvents(token, conn.calendarId!, { syncToken, pageToken });
      } catch (err) {
        if (err instanceof GoogleApiError && err.kind === "GONE" && syncToken) {
          // Sync token expired: wipe it and do a full resync (documented 410 recovery).
          syncToken = undefined;
          pageToken = undefined;
          fullResync = true;
          continue;
        }
        if (err instanceof GoogleApiError && err.kind === "NOT_FOUND") throw new CalendarMissing();
        throw err;
      }
      for (const item of result.items ?? []) {
        const r = await applyRemoteEvent(db, conn, item, now);
        counts[r] = (counts[r] ?? 0) + 1;
      }
      pageToken = result.nextPageToken;
      if (!pageToken) {
        nextSyncToken = result.nextSyncToken;
        break;
      }
    }
    const pushLive = await renewChannel(db, deps, conn, token);
    await db
      .update(gcc)
      .set({
        syncToken: nextSyncToken ?? conn.syncToken,
        lastSyncedAt: now,
        syncNextAt: new Date(now.getTime() + (pushLive ? POLL_WITH_PUSH_MS : POLL_MS)),
        syncLockedUntil: null,
        syncFailures: 0,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(gcc.id, conn.id));
    return { status: "OK", applied: counts.applied ?? 0, fullResync };
  } catch (err) {
    if (err instanceof ReconnectRequired) return { status: "RECONNECT", applied: 0, fullResync };
    if (err instanceof CredentialsUnreadable) {
      // Tokens and status stay as they are; the error is already on the connection.
      await db
        .update(gcc)
        .set({ syncNextAt: new Date(now.getTime() + POLL_MS), syncLockedUntil: null })
        .where(eq(gcc.id, conn.id));
      return { status: "CREDENTIALS", applied: 0, fullResync };
    }
    if (err instanceof CalendarMissing) {
      await markCalendarMissing(db, conn.id, now);
      await db.update(gcc).set({ syncLockedUntil: null }).where(eq(gcc.id, conn.id));
      return { status: "CALENDAR_MISSING", applied: 0, fullResync };
    }
    if (err instanceof GoogleApiError && err.kind === "SCOPE") {
      await markNeedsReconnect(db, conn.id, "Se quitó el permiso de calendario en Google. Hay que reconectar.", now);
      return { status: "RECONNECT", applied: 0, fullResync };
    }
    if (err instanceof GoogleApiError && err.kind === "AUTH") await forgetAccessToken(db, conn.id);
    const failures = conn.syncFailures + 1;
    logger.warn("calendar.pull_failed", {
      connectionId: conn.id,
      kind: err instanceof GoogleApiError ? err.kind : "UNKNOWN",
      failures,
    });
    await db
      .update(gcc)
      .set({
        syncFailures: failures,
        lastError: describeGoogleError(err),
        syncNextAt: new Date(now.getTime() + Math.min(60 * 60_000, 60_000 * 2 ** Math.min(failures, 6))),
        syncLockedUntil: null,
        updatedAt: now,
      })
      .where(eq(gcc.id, conn.id));
    return { status: "RETRY", applied: 0, fullResync };
  }
}

/**
 * Creates a new channel before the current one expires; Google never renews
 * them. Returns whether a live channel exists afterwards.
 */
export async function renewChannel(db: DbClient, deps: GoogleDeps, conn: ConnectionRow, token: string): Promise<boolean> {
  const now = nowOf(deps);
  if (!deps.config.webhookUrl || !conn.calendarId) return false;
  const liveUntil = conn.channelId && conn.channelExpiresAt ? conn.channelExpiresAt.getTime() - now.getTime() : 0;
  if (liveUntil > CHANNEL_RENEW_BEFORE_MS) return true;
  const id = crypto.randomUUID();
  const secret = randomToken(32);
  try {
    const res = await deps.api.watchEvents(token, conn.calendarId, { id, token: secret, address: deps.config.webhookUrl, ttlSeconds: CHANNEL_TTL_S });
    await db
      .update(gcc)
      .set({ channelId: id, channelResourceId: res.resourceId, channelTokenHash: sha256(secret), channelExpiresAt: new Date(res.expiration), updatedAt: now })
      .where(eq(gcc.id, conn.id));
  } catch (err) {
    logger.warn("calendar.watch_failed", { connectionId: conn.id, kind: err instanceof GoogleApiError ? err.kind : "UNKNOWN" });
    return liveUntil > 0;
  }
  if (conn.channelId && conn.channelResourceId) {
    // Overlap is expected: the old channel stops only after the new one exists.
    await deps.api.stopChannel(token, { id: conn.channelId, resourceId: conn.channelResourceId }).catch(() => undefined);
  }
  return true;
}

export type NotificationHeaders = { channelId: string | null; token: string | null; resourceId: string | null; state: string | null };

/**
 * Webhook: authenticates the channel by id + token hash + resource id and
 * only schedules a sync. Unknown or forged notifications are ignored.
 */
export async function handleCalendarNotification(db: DbClient, h: NotificationHeaders, now: Date = new Date()): Promise<"scheduled" | "ignored"> {
  if (!h.channelId || !h.token || !h.resourceId || h.channelId.length > 64 || h.token.length > 256) return "ignored";
  const [conn] = await db
    .select({ id: gcc.id, hash: gcc.channelTokenHash, resourceId: gcc.channelResourceId, status: gcc.status })
    .from(gcc)
    .where(eq(gcc.channelId, h.channelId));
  if (!conn?.hash || conn.status !== "ACTIVE" || conn.resourceId !== h.resourceId || !sameHash(sha256(h.token), conn.hash)) return "ignored";
  if (h.state === "sync") return "ignored";
  await db.update(gcc).set({ syncNextAt: now }).where(eq(gcc.id, conn.id));
  return "scheduled";
}
