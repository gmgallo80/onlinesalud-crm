/**
 * Server-side access to a user's Google tokens. Tokens are only ever unsealed
 * here, used for one request and never returned to callers outside services.
 */
import { and, eq, inArray } from "drizzle-orm";

import type { DbClient } from "@/db";
import { appointmentCalendarEvents as ace, googleCalendarConnections as gcc } from "@/db/agenda";
import { readGoogleCalendarConfig, SCOPE_CALENDAR_APP, type GoogleCalendarConfig } from "@/integrations/google-calendar/config";
import { seal, unseal } from "@/integrations/google-calendar/crypto";
import { createLiveGoogleCalendarApi } from "@/integrations/google-calendar/live-api";
import { grantedScopes } from "@/integrations/google-calendar/oauth";
import { GoogleApiError, type GoogleCalendarApi } from "@/integrations/google-calendar/types";
import { logger } from "@/lib/logger";
import { CREDENTIALS_UNREADABLE_MESSAGE, recomputeSyncStatus } from "@/services/calendar-plan";

export type GoogleDeps = { api: GoogleCalendarApi; config: GoogleCalendarConfig; now?: () => Date };

/** Null when the server has no Calendar credentials: the agenda works CRM-only. */
export function googleDepsFromEnv(): GoogleDeps | null {
  const result = readGoogleCalendarConfig();
  if (!result.ok) return null;
  return { api: createLiveGoogleCalendarApi(result.config), config: result.config };
}

export const nowOf = (deps: Pick<GoogleDeps, "now">) => deps.now?.() ?? new Date();

export type ConnectionRow = typeof gcc.$inferSelect;

export class ReconnectRequired extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReconnectRequired";
  }
}

/**
 * Local failure: the stored ciphertext cannot be decrypted with this server's
 * GOOGLE_CALENDAR_TOKEN_KEY (wrong or rotated key, corrupted data). Google has
 * not rejected anything, so tokens and connection state are kept untouched.
 */
export class CredentialsUnreadable extends Error {
  constructor() {
    super("CREDENTIALS_UNREADABLE");
    this.name = "CredentialsUnreadable";
  }
}

export class CalendarMissing extends Error {
  constructor() {
    super("CALENDAR_MISSING");
    this.name = "CalendarMissing";
  }
}

/** Re-derives the state of every appointment linked to a connection. */
export async function recomputeForConnection(db: DbClient, connectionId: string): Promise<void> {
  const ids = await db.selectDistinct({ id: ace.appointmentId }).from(ace).where(eq(ace.connectionId, connectionId));
  for (const { id } of ids) await recomputeSyncStatus(db, id);
}

/** Expired, revoked or narrowed grants: tokens are wiped, history is kept. */
export async function markNeedsReconnect(db: DbClient, connectionId: string, message: string, now: Date): Promise<void> {
  await db
    .update(gcc)
    .set({
      status: "NEEDS_RECONNECT",
      accessTokenSealed: null,
      accessTokenExpiresAt: null,
      refreshTokenSealed: null,
      lastError: message,
      updatedAt: now,
    })
    .where(and(eq(gcc.id, connectionId), inArray(gcc.status, ["ACTIVE", "NEEDS_RECONNECT"])));
  await recomputeForConnection(db, connectionId);
}

export async function markCalendarMissing(db: DbClient, connectionId: string, now: Date): Promise<void> {
  await db
    .update(gcc)
    .set({ calendarState: "MISSING", syncToken: null, lastError: "El calendario Opciones de Salud CRM ya no existe en Google.", updatedAt: now })
    .where(eq(gcc.id, connectionId));
  await recomputeForConnection(db, connectionId);
}

/** Records a local decryption failure without touching tokens or status. */
async function markCredentialsUnreadable(db: DbClient, connectionId: string, now: Date) {
  logger.warn("calendar.credentials_unreadable", { connectionId });
  await db
    .update(gcc)
    .set({ lastError: CREDENTIALS_UNREADABLE_MESSAGE, updatedAt: now })
    .where(and(eq(gcc.id, connectionId), eq(gcc.status, "ACTIVE")));
  await recomputeForConnection(db, connectionId);
}

async function clearCredentialsError(db: DbClient, conn: ConnectionRow) {
  if (conn.lastError !== CREDENTIALS_UNREADABLE_MESSAGE) return;
  await db
    .update(gcc)
    .set({ lastError: null })
    .where(and(eq(gcc.id, conn.id), eq(gcc.lastError, CREDENTIALS_UNREADABLE_MESSAGE)));
  conn.lastError = null;
  await recomputeForConnection(db, conn.id);
}

/**
 * Returns a valid access token, refreshing (and persisting) it when needed.
 * Only a rejection confirmed by Google (invalid_grant, scope removed) wipes
 * tokens; a token this server cannot decrypt throws CredentialsUnreadable.
 */
export async function accessTokenFor(db: DbClient, deps: GoogleDeps, conn: ConnectionRow): Promise<string> {
  const now = nowOf(deps);
  if (conn.status !== "ACTIVE") throw new ReconnectRequired("La conexión con Google no está activa.");
  const cached = unseal(conn.accessTokenSealed, deps.config.tokenKey);
  if (cached && conn.accessTokenExpiresAt && conn.accessTokenExpiresAt.getTime() - now.getTime() > 60_000) {
    await clearCredentialsError(db, conn);
    return cached;
  }
  if (!conn.refreshTokenSealed) {
    await markNeedsReconnect(db, conn.id, "No hay credenciales de Google guardadas. Hay que reconectar.", now);
    throw new ReconnectRequired("missing_refresh_token");
  }
  const refresh = unseal(conn.refreshTokenSealed, deps.config.tokenKey);
  if (!refresh) {
    await markCredentialsUnreadable(db, conn.id, now);
    throw new CredentialsUnreadable();
  }
  let tokens;
  try {
    tokens = await deps.api.refreshAccessToken(refresh);
  } catch (err) {
    if (err instanceof GoogleApiError && err.kind === "AUTH") {
      await markNeedsReconnect(db, conn.id, "Google revocó o venció el acceso. Hay que reconectar.", now);
      throw new ReconnectRequired("invalid_grant");
    }
    throw err;
  }
  if (tokens.scope && !grantedScopes(tokens.scope).has(SCOPE_CALENDAR_APP)) {
    await markNeedsReconnect(db, conn.id, "Se quitó el permiso de calendario en Google. Hay que reconectar.", now);
    throw new ReconnectRequired("scope_removed");
  }
  const expiresAt = new Date(now.getTime() + tokens.expiresIn * 1000);
  await db
    .update(gcc)
    .set({
      accessTokenSealed: seal(tokens.accessToken, deps.config.tokenKey),
      accessTokenExpiresAt: expiresAt,
      ...(tokens.refreshToken ? { refreshTokenSealed: seal(tokens.refreshToken, deps.config.tokenKey) } : {}),
      ...(tokens.scope ? { scopes: tokens.scope } : {}),
      updatedAt: now,
    })
    .where(eq(gcc.id, conn.id));
  conn.accessTokenExpiresAt = expiresAt;
  await clearCredentialsError(db, conn);
  return tokens.accessToken;
}

/** Drops a cached access token after a 401 so the next attempt refreshes it. */
export async function forgetAccessToken(db: DbClient, connectionId: string): Promise<void> {
  await db.update(gcc).set({ accessTokenSealed: null, accessTokenExpiresAt: null }).where(eq(gcc.id, connectionId));
}

export function describeGoogleError(err: unknown): string {
  if (!(err instanceof GoogleApiError)) return "Error inesperado al sincronizar.";
  switch (err.kind) {
    case "RATE_LIMIT":
      return "Google limitó temporalmente las solicitudes (cuota). Se reintentará.";
    case "SERVER":
    case "NETWORK":
      return "Google no respondió. Se reintentará.";
    case "FORBIDDEN":
      return "Google rechazó la operación por permisos.";
    case "CONFIG":
      return "Las credenciales OAuth del servidor no son válidas.";
    default:
      return `Google rechazó la operación (${err.status}).`;
  }
}
