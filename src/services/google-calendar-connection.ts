/**
 * Per-user Google Workspace connection (independent from the CRM login).
 *
 * - The OAuth attempt is bound to the authenticated CRM user: single-use
 *   state (stored hashed), PKCE S256 and nonce, valid 10 minutes.
 * - The Google identity and the Workspace domain come only from the verified
 *   ID token of the server-side code exchange.
 * - One Google account ↔ one CRM user. Nobody can attach or take over another
 *   user's connection: every operation acts on the caller's own row.
 * - Disconnecting revokes and wipes tokens but keeps the CRM history and the
 *   calendar id, so a reconnect reuses the same "Opciones de Salud CRM" calendar.
 */
import { and, eq, gte, ne, sql } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { appointmentCalendarEvents as ace, appointments, googleCalendarConnections as gcc, googleOauthStates } from "@/db/agenda";
import { users } from "@/db/schema";
import type { AppointmentStatus } from "@/features/agenda/domain";
import { CONNECT_SCOPES, CRM_CALENDAR_NAME, SCOPE_CALENDAR_APP, SCOPE_FREEBUSY } from "@/integrations/google-calendar/config";
import { pkceChallenge, randomToken, seal, sha256, unseal } from "@/integrations/google-calendar/crypto";
import { buildAuthorizationUrl, grantedScopes, GoogleIdentityError, verifyIdentityClaims } from "@/integrations/google-calendar/oauth";
import { GoogleApiError } from "@/integrations/google-calendar/types";
import { APP_TIME_ZONE } from "@/lib/datetime";
import { logger } from "@/lib/logger";
import { planCalendarSync } from "@/services/calendar-plan";
import { accessTokenFor, nowOf, recomputeForConnection, type GoogleDeps } from "@/services/google-access";

export type CalendarActor = { id: string; organizationId: string };
export type AuthPurpose = "CONNECT" | "FREEBUSY";

const STATE_TTL_MS = 10 * 60_000;
const MAX_STARTS_PER_WINDOW = 10;

export class CalendarConnectionError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "CalendarConnectionError";
  }
}

async function actorEmail(db: DbClient, actor: CalendarActor): Promise<string> {
  const [u] = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, actor.id), eq(users.organizationId, actor.organizationId), eq(users.isActive, true)));
  if (!u) throw new CalendarConnectionError("FORBIDDEN");
  return u.email.trim().toLowerCase();
}

async function ownConnection(db: DbClient, actor: CalendarActor) {
  const [row] = await db
    .select()
    .from(gcc)
    .where(and(eq(gcc.userId, actor.id), eq(gcc.organizationId, actor.organizationId)));
  return row ?? null;
}

export async function startGoogleAuth(db: Database, actor: CalendarActor, purpose: AuthPurpose, deps: GoogleDeps): Promise<string> {
  const now = nowOf(deps);
  const email = await actorEmail(db, actor);
  if (purpose === "FREEBUSY") {
    const conn = await ownConnection(db, actor);
    if (conn?.status !== "ACTIVE") throw new CalendarConnectionError("NOT_CONNECTED");
  }
  const [{ recent }] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(googleOauthStates)
    .where(and(eq(googleOauthStates.userId, actor.id), gte(googleOauthStates.createdAt, new Date(now.getTime() - STATE_TTL_MS))));
  if (recent >= MAX_STARTS_PER_WINDOW) throw new CalendarConnectionError("TOO_MANY_ATTEMPTS");

  const state = randomToken(32);
  const verifier = randomToken(48);
  const nonce = randomToken(24);
  await db.insert(googleOauthStates).values({
    organizationId: actor.organizationId,
    userId: actor.id,
    stateHash: sha256(state),
    verifierSealed: seal(verifier, deps.config.tokenKey),
    nonceHash: sha256(nonce),
    purpose,
    expiresAt: new Date(now.getTime() + STATE_TTL_MS),
  });
  return buildAuthorizationUrl({
    clientId: deps.config.clientId,
    redirectUri: deps.config.redirectUri,
    scopes: purpose === "CONNECT" ? CONNECT_SCOPES : ["openid", "email", SCOPE_FREEBUSY],
    state,
    codeChallenge: pkceChallenge(verifier),
    nonce,
    domain: deps.config.allowedDomain,
    loginHint: email.endsWith(`@${deps.config.allowedDomain}`) ? email : undefined,
  });
}

export type CallbackCode =
  | "CONNECTED"
  | "FREEBUSY_ENABLED"
  | "CANCELLED"
  | "INVALID_STATE"
  | "WRONG_DOMAIN"
  | "UNVERIFIED_EMAIL"
  | "EMAIL_MISMATCH"
  | "ACCOUNT_TAKEN"
  | "OTHER_ACCOUNT"
  | "MISSING_SCOPE"
  | "NO_REFRESH_TOKEN"
  | "GOOGLE_ERROR";

export async function completeGoogleAuth(
  db: Database,
  actor: CalendarActor,
  params: { state: string | null; code: string | null; error: string | null },
  deps: GoogleDeps
): Promise<CallbackCode> {
  const now = nowOf(deps);
  if (!params.state || params.state.length > 200) return "INVALID_STATE";
  // Single use, bound to this CRM user and organization, not expired.
  const [attempt] = await db
    .update(googleOauthStates)
    .set({ usedAt: now })
    .where(
      and(
        eq(googleOauthStates.stateHash, sha256(params.state)),
        eq(googleOauthStates.userId, actor.id),
        eq(googleOauthStates.organizationId, actor.organizationId),
        sql`${googleOauthStates.usedAt} is null`,
        gte(googleOauthStates.expiresAt, now)
      )
    )
    .returning();
  if (!attempt) return "INVALID_STATE";
  if (params.error || !params.code) return "CANCELLED";
  const verifier = unseal(attempt.verifierSealed, deps.config.tokenKey);
  if (!verifier) return "INVALID_STATE";

  let tokens;
  try {
    tokens = await deps.api.exchangeCode({ code: params.code, verifier, redirectUri: deps.config.redirectUri });
  } catch (err) {
    logger.warn("calendar.oauth_exchange_failed", { kind: err instanceof GoogleApiError ? err.kind : "UNKNOWN" });
    return "GOOGLE_ERROR";
  }
  const discard = async () => {
    await deps.api.revokeToken(tokens.refreshToken ?? tokens.accessToken).catch(() => undefined);
  };

  let identity;
  try {
    identity = verifyIdentityClaims(tokens.idToken, {
      clientId: deps.config.clientId,
      nonceHash: attempt.nonceHash,
      domain: deps.config.allowedDomain,
      now,
    });
  } catch (err) {
    await discard();
    if (err instanceof GoogleIdentityError) return err.code === "INVALID_TOKEN" ? "INVALID_STATE" : err.code;
    return "GOOGLE_ERROR";
  }

  const crmEmail = await actorEmail(db, actor);
  if (crmEmail.endsWith(`@${deps.config.allowedDomain}`) && crmEmail !== identity.email) {
    await discard();
    return "EMAIL_MISMATCH";
  }
  const scopes = grantedScopes(tokens.scope);
  const needed = attempt.purpose === "CONNECT" ? SCOPE_CALENDAR_APP : SCOPE_FREEBUSY;
  if (!scopes.has(needed)) {
    if (attempt.purpose === "CONNECT") await discard();
    return "MISSING_SCOPE";
  }

  const result = await db.transaction(async (tx): Promise<CallbackCode | { connectionId: string }> => {
    // Serialises concurrent callbacks of the same user (two tabs).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gcal:${actor.id}`}))`);
    const [taken] = await tx
      .select({ id: gcc.id })
      .from(gcc)
      .where(and(eq(gcc.googleSub, identity.sub), ne(gcc.userId, actor.id), ne(gcc.status, "DISCONNECTED")));
    if (taken) return "ACCOUNT_TAKEN";
    const existing = await ownConnection(tx, actor);
    if (existing && existing.status !== "DISCONNECTED" && existing.googleSub && existing.googleSub !== identity.sub) return "OTHER_ACCOUNT";
    if (attempt.purpose === "FREEBUSY") {
      if (existing?.status !== "ACTIVE" || existing.googleSub !== identity.sub) return "OTHER_ACCOUNT";
      await tx
        .update(gcc)
        .set({
          freeBusyEnabled: true,
          scopes: tokens.scope,
          accessTokenSealed: seal(tokens.accessToken, deps.config.tokenKey),
          accessTokenExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000),
          ...(tokens.refreshToken ? { refreshTokenSealed: seal(tokens.refreshToken, deps.config.tokenKey) } : {}),
          updatedAt: now,
        })
        .where(eq(gcc.id, existing.id));
      return "FREEBUSY_ENABLED";
    }
    const sameAccount = existing?.googleSub === identity.sub;
    const refresh = tokens.refreshToken ?? (sameAccount ? unseal(existing?.refreshTokenSealed, deps.config.tokenKey) : null);
    if (!refresh) return "NO_REFRESH_TOKEN";
    const values = {
      status: "ACTIVE",
      googleSub: identity.sub,
      googleEmail: identity.email,
      scopes: tokens.scope,
      refreshTokenSealed: seal(refresh, deps.config.tokenKey),
      accessTokenSealed: seal(tokens.accessToken, deps.config.tokenKey),
      accessTokenExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000),
      freeBusyEnabled: sameAccount && scopes.has(SCOPE_FREEBUSY) ? existing!.freeBusyEnabled : false,
      lastError: null,
      syncFailures: 0,
      syncNextAt: now,
      connectedAt: now,
      disconnectedAt: null,
      updatedAt: now,
    } as const;
    if (!existing) {
      const [row] = await tx
        .insert(gcc)
        .values({ organizationId: actor.organizationId, userId: actor.id, ...values })
        .returning({ id: gcc.id });
      return { connectionId: row.id };
    }
    if (existing.googleSub && !sameAccount) {
      // Another Google account after a disconnect: the old calendar is unreachable.
      await tx
        .update(gcc)
        .set({ ...values, calendarId: null, calendarState: "NONE", syncToken: null, channelId: null, channelResourceId: null, channelTokenHash: null, channelExpiresAt: null })
        .where(eq(gcc.id, existing.id));
      await resetEventsForNewCalendar(tx, existing.id, now);
    } else {
      await tx.update(gcc).set(values).where(eq(gcc.id, existing.id));
    }
    return { connectionId: existing.id };
  });
  if (typeof result === "string") {
    if (result !== "FREEBUSY_ENABLED" && attempt.purpose === "CONNECT") await discard();
    return result;
  }
  try {
    await ensureCrmCalendar(db, deps, result.connectionId, false);
  } catch (err) {
    logger.warn("calendar.ensure_calendar_failed", { kind: err instanceof GoogleApiError ? err.kind : "UNKNOWN" });
  }
  await enqueueUpcoming(db, actor, now);
  return "CONNECTED";
}

/** On a new calendar every live link is pushed again; deletions are moot. */
async function resetEventsForNewCalendar(tx: DbClient, connectionId: string, now: Date) {
  await tx
    .update(ace)
    .set({ calendarId: null, etag: null, state: "PENDING", attempts: 0, nextAttemptAt: now, lastError: null, updatedAt: now })
    .where(and(eq(ace.connectionId, connectionId), eq(ace.desired, "PRESENT")));
  await tx
    .update(ace)
    .set({ state: "REMOVED", etag: null, lockedUntil: null, updatedAt: now })
    .where(and(eq(ace.connectionId, connectionId), eq(ace.desired, "ABSENT")));
}

/**
 * Creates the secondary calendar once and stores its id. With an existing id
 * it is verified, never duplicated; a calendar deleted in Google is only
 * recreated through the explicit `recreate` action.
 */
export async function ensureCrmCalendar(db: Database, deps: GoogleDeps, connectionId: string, recreate: boolean): Promise<"OK" | "MISSING"> {
  const [current] = await db.select().from(gcc).where(eq(gcc.id, connectionId));
  if (!current || current.status !== "ACTIVE") throw new CalendarConnectionError("NOT_CONNECTED");
  // Outside the transaction: a revoked grant must stay recorded even if this call fails.
  const token = await accessTokenFor(db, deps, current);
  return db.transaction(async (tx) => {
    const [conn] = await tx.select().from(gcc).where(eq(gcc.id, connectionId)).for("update");
    if (!conn || conn.status !== "ACTIVE") throw new CalendarConnectionError("NOT_CONNECTED");
    const now = nowOf(deps);
    if (conn.calendarId && !recreate) {
      try {
        await deps.api.getCalendar(token, conn.calendarId);
        await tx.update(gcc).set({ calendarState: "OK", updatedAt: now }).where(eq(gcc.id, conn.id));
        return "OK";
      } catch (err) {
        if (!(err instanceof GoogleApiError && (err.kind === "NOT_FOUND" || err.kind === "GONE"))) throw err;
        await tx.update(gcc).set({ calendarState: "MISSING", updatedAt: now }).where(eq(gcc.id, conn.id));
        await recomputeForConnection(tx, conn.id);
        return "MISSING";
      }
    }
    if (conn.calendarId && recreate && conn.calendarState !== "MISSING") return "OK";
    const created = await deps.api.createCalendar(token, { summary: CRM_CALENDAR_NAME, timeZone: APP_TIME_ZONE });
    await tx
      .update(gcc)
      .set({ calendarId: created.id, calendarState: "OK", syncToken: null, syncNextAt: now, channelId: null, channelResourceId: null, channelTokenHash: null, channelExpiresAt: null, lastError: null, updatedAt: now })
      .where(eq(gcc.id, conn.id));
    if (conn.calendarId) await resetEventsForNewCalendar(tx, conn.id, now);
    await recomputeForConnection(tx, conn.id);
    return "OK";
  });
}

/** After (re)connecting, upcoming confirmed appointments of the user go to Google. */
async function enqueueUpcoming(db: Database, actor: CalendarActor, now: Date) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: appointments.id, organizationId: appointments.organizationId, status: appointments.status, assignedToId: appointments.assignedToId, version: appointments.version })
      .from(appointments)
      .where(and(eq(appointments.organizationId, actor.organizationId), eq(appointments.assignedToId, actor.id), gte(appointments.endsAt, now)))
      .for("update");
    for (const r of rows) await planCalendarSync(tx, { ...r, status: r.status as AppointmentStatus }, now);
    const linked = await tx
      .selectDistinct({ id: ace.appointmentId })
      .from(ace)
      .innerJoin(gcc, eq(gcc.id, ace.connectionId))
      .where(eq(gcc.userId, actor.id));
    for (const { id } of linked) {
      const [a] = await tx
        .select({ id: appointments.id, organizationId: appointments.organizationId, status: appointments.status, assignedToId: appointments.assignedToId, version: appointments.version })
        .from(appointments)
        .where(eq(appointments.id, id));
      if (a) await planCalendarSync(tx, { ...a, status: a.status as AppointmentStatus }, now);
    }
  });
}

export async function recreateCrmCalendar(db: Database, actor: CalendarActor, deps: GoogleDeps): Promise<"OK" | "MISSING"> {
  const conn = await ownConnection(db, actor);
  if (!conn || conn.status !== "ACTIVE") throw new CalendarConnectionError("NOT_CONNECTED");
  return ensureCrmCalendar(db, deps, conn.id, true);
}

/** Stops using free/busy in the CRM. Google keeps the grant until the user disconnects. */
export async function disableFreeBusySharing(db: Database, actor: CalendarActor): Promise<void> {
  await db
    .update(gcc)
    .set({ freeBusyEnabled: false, updatedAt: new Date() })
    .where(and(eq(gcc.userId, actor.id), eq(gcc.organizationId, actor.organizationId)));
}

/** Revokes at Google (best effort) and wipes tokens. CRM history is untouched. */
export async function disconnectGoogle(db: Database, actor: CalendarActor, deps: GoogleDeps | null): Promise<void> {
  const conn = await ownConnection(db, actor);
  if (!conn || conn.status === "DISCONNECTED") return;
  if (deps) {
    if (conn.status === "ACTIVE" && conn.channelId && conn.channelResourceId) {
      try {
        const token = await accessTokenFor(db, deps, conn);
        await deps.api.stopChannel(token, { id: conn.channelId, resourceId: conn.channelResourceId });
      } catch {
        // The channel expires on its own; notifications for it are ignored.
      }
    }
    const refresh = unseal(conn.refreshTokenSealed, deps.config.tokenKey);
    if (refresh) await deps.api.revokeToken(refresh).catch(() => undefined);
  }
  const now = new Date();
  await db
    .update(gcc)
    .set({
      status: "DISCONNECTED",
      refreshTokenSealed: null,
      accessTokenSealed: null,
      accessTokenExpiresAt: null,
      scopes: "",
      freeBusyEnabled: false,
      channelId: null,
      channelResourceId: null,
      channelTokenHash: null,
      channelExpiresAt: null,
      syncLockedUntil: null,
      lastError: null,
      disconnectedAt: now,
      updatedAt: now,
    })
    .where(eq(gcc.id, conn.id));
  await recomputeForConnection(db, conn.id);
}

export type ConnectionView = {
  configured: boolean;
  status: "NONE" | "ACTIVE" | "NEEDS_RECONNECT" | "DISCONNECTED";
  email: string | null;
  calendarState: "NONE" | "OK" | "MISSING";
  freeBusy: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;
  pushActive: boolean;
};

export async function connectionView(db: DbClient, actor: CalendarActor, configured: boolean): Promise<ConnectionView> {
  const conn = await ownConnection(db, actor);
  return {
    configured,
    status: (conn?.status as ConnectionView["status"]) ?? "NONE",
    email: conn?.googleEmail ?? null,
    calendarState: (conn?.calendarState as ConnectionView["calendarState"]) ?? "NONE",
    freeBusy: !!conn?.freeBusyEnabled && grantedScopes(conn.scopes).has(SCOPE_FREEBUSY),
    lastSyncedAt: conn?.lastSyncedAt ?? null,
    lastError: conn?.lastError ?? null,
    pushActive: !!conn?.channelId && !!conn.channelExpiresAt && conn.channelExpiresAt > new Date(),
  };
}
