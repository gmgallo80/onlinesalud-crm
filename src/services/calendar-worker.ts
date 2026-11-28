import { and, eq, isNotNull, lt, or } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { googleCalendarConnections as gcc, googleOauthStates } from "@/db/agenda";
import { unseal } from "@/integrations/google-calendar/crypto";
import { claimConnections, pullConnection } from "@/services/calendar-pull";
import { claimRows, pushRow, type PushOutcome } from "@/services/calendar-push";
import { markNeedsReconnect, nowOf, type GoogleDeps } from "@/services/google-access";

export type SyncRunSummary = { pushed: Partial<Record<PushOutcome, number>>; pulled: number; applied: number; fullResyncs: number };

export class TokenKeyMismatchError extends Error {
  constructor() {
    super(
      "GOOGLE_CALENDAR_TOKEN_KEY no descifra ningún token guardado: no coincide con la de la aplicación. No se sincronizó ni se modificó nada. " +
        "Corregir la variable de la tarea programada. Solo si la clave se rotó a propósito: npm run calendar:sync -- --accept-new-key (informe, no modifica nada)."
    );
  }
}

export type TokenKeyReport = { active: number; readable: number; unreadable: { connectionId: string; googleEmail: string | null }[] };

/** Read-only: which active connections can be decrypted with this key. */
export async function inspectTokenKey(db: DbClient, tokenKey: string): Promise<TokenKeyReport> {
  const rows = await db
    .select({ id: gcc.id, email: gcc.googleEmail, sealed: gcc.refreshTokenSealed })
    .from(gcc)
    .where(and(eq(gcc.status, "ACTIVE"), isNotNull(gcc.refreshTokenSealed)))
    .orderBy(gcc.createdAt);
  const unreadable = rows.filter((r) => !unseal(r.sealed, tokenKey)).map((r) => ({ connectionId: r.id, googleEmail: r.email }));
  return { active: rows.length, readable: rows.length - unreadable.length, unreadable };
}

export class TokenKeyConfirmationError extends Error {
  constructor(expected: number, actual: number) {
    super(`La confirmación no coincide: se indicó ${expected} y hoy hay ${actual} conexiones no descifrables. No se modificó nada.`);
  }
}

/**
 * Only after a deliberate key rotation, never from a normal pass. For each
 * active connection whose refresh token this key cannot decrypt: status
 * NEEDS_RECONNECT and its unreadable token ciphertexts are discarded. The row
 * itself, the Google account, the calendar id, appointments, history and the
 * events already in Google are kept. `expected` must equal the number of
 * affected connections shown by inspectTokenKey, or nothing changes.
 */
export async function acceptNewTokenKey(db: Database, tokenKey: string, expected: number, now: Date = new Date()): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: gcc.id, sealed: gcc.refreshTokenSealed })
      .from(gcc)
      .where(and(eq(gcc.status, "ACTIVE"), isNotNull(gcc.refreshTokenSealed)))
      .for("update");
    const unreadable = rows.filter((r) => !unseal(r.sealed, tokenKey));
    if (unreadable.length !== expected) throw new TokenKeyConfirmationError(expected, unreadable.length);
    for (const r of unreadable) {
      await markNeedsReconnect(tx, r.id, "La clave de cifrado del servidor se rotó: hay que reconectar Google Calendar.", now);
    }
    return unreadable.length;
  });
}

/**
 * One bounded pass, safe to run concurrently (rows and connections are
 * claimed with SKIP LOCKED and expiring locks). Meant for a cron job.
 *
 * Never discards tokens because of a decryption problem: a connection it
 * cannot decrypt keeps its data and shows a recoverable configuration error,
 * while the others keep syncing. If no active connection can be decrypted,
 * the key is almost certainly not the app's, so it stops without changes.
 */
export async function runCalendarSyncOnce(
  db: Database,
  deps: GoogleDeps,
  opts: { maxRows?: number; maxConnections?: number } = {}
): Promise<SyncRunSummary> {
  const now = nowOf(deps);
  const keyReport = await inspectTokenKey(db, deps.config.tokenKey);
  if (keyReport.active > 0 && keyReport.readable === 0) throw new TokenKeyMismatchError();
  const summary: SyncRunSummary = { pushed: {}, pulled: 0, applied: 0, fullResyncs: 0 };
  for (const row of await claimRows(db, now, opts.maxRows ?? 50)) {
    const outcome = await pushRow(db, deps, row);
    summary.pushed[outcome] = (summary.pushed[outcome] ?? 0) + 1;
  }
  for (const conn of await claimConnections(db, now, opts.maxConnections ?? 20)) {
    const r = await pullConnection(db, deps, conn);
    summary.pulled += 1;
    summary.applied += r.applied;
    if (r.fullResync) summary.fullResyncs += 1;
  }
  await db
    .delete(googleOauthStates)
    .where(or(lt(googleOauthStates.expiresAt, new Date(now.getTime() - 86_400_000)), and(isNotNull(googleOauthStates.usedAt), lt(googleOauthStates.usedAt, new Date(now.getTime() - 86_400_000)))));
  return summary;
}

/**
 * Best-effort immediate push after a save. Failures are left to the worker:
 * the row stays PENDING and the UI keeps showing it as pending, never synced.
 */
export async function pushAppointmentNow(db: Database, deps: GoogleDeps | null, appointmentId: string): Promise<void> {
  if (!deps) return;
  try {
    for (const row of await claimRows(db, nowOf(deps), 5, appointmentId)) await pushRow(db, deps, row);
  } catch {
    // The outbox row is durable; the worker retries.
  }
}