/**
 * Live Google Calendar client over the documented REST endpoints. Server-only:
 * it handles OAuth tokens. Never log request bodies or tokens.
 */
import type { GoogleCalendarConfig } from "./config";
import {
  GoogleApiError,
  type EventPage,
  type GoogleCalendarApi,
  type GoogleEvent,
  type GoogleTokenSet,
} from "./types";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 15_000;
/** Guests the user added in Google are never notified by a CRM write. */
const SILENT = "sendUpdates=none";

type Fetch = typeof fetch;

const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"]);
const SCOPE_REASONS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);

async function errorFrom(res: Response): Promise<GoogleApiError> {
  let reason = "";
  let oauthError = "";
  try {
    const body = (await res.json()) as {
      error?: string | { status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] };
    };
    if (typeof body.error === "string") oauthError = body.error;
    else if (body.error) reason = body.error.errors?.[0]?.reason ?? body.error.details?.[0]?.reason ?? body.error.status ?? "";
  } catch {
    // Non-JSON error bodies are classified by status alone.
  }
  const s = res.status;
  if (oauthError === "invalid_grant") return new GoogleApiError("AUTH", s, oauthError);
  if (oauthError === "invalid_client" || oauthError === "unauthorized_client") return new GoogleApiError("CONFIG", s, oauthError);
  if (oauthError) return new GoogleApiError("INVALID", s, oauthError);
  if (s === 401) return new GoogleApiError("AUTH", s, reason);
  if (s === 429 || (s === 403 && RATE_REASONS.has(reason))) return new GoogleApiError("RATE_LIMIT", s, reason);
  if (s === 403 && SCOPE_REASONS.has(reason)) return new GoogleApiError("SCOPE", s, reason);
  if (s === 403) return new GoogleApiError("FORBIDDEN", s, reason);
  if (s === 404) return new GoogleApiError("NOT_FOUND", s, reason);
  if (s === 409) return new GoogleApiError("CONFLICT", s, reason);
  if (s === 410) return new GoogleApiError("GONE", s, reason);
  if (s === 412) return new GoogleApiError("PRECONDITION", s, reason);
  if (s >= 500) return new GoogleApiError("SERVER", s, reason);
  return new GoogleApiError("INVALID", s, reason);
}

export function createLiveGoogleCalendarApi(config: GoogleCalendarConfig, fetchImpl: Fetch = fetch): GoogleCalendarApi {
  async function call(url: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    } catch {
      throw new GoogleApiError("NETWORK", 0);
    }
    if (!res.ok) throw await errorFrom(res);
    return res;
  }

  async function form(url: string, params: Record<string, string>): Promise<Response> {
    return call(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
  }

  async function api<T>(accessToken: string, path: string, init: RequestInit & { ifMatch?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
    if (init.body) headers["Content-Type"] = "application/json";
    if (init.ifMatch) headers["If-Match"] = init.ifMatch;
    const res = await call(`${API}${path}`, { ...init, headers });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  function tokens(body: Record<string, unknown>): GoogleTokenSet {
    if (typeof body.access_token !== "string") throw new GoogleApiError("INVALID", 200, "missing_access_token");
    return {
      accessToken: body.access_token,
      expiresIn: typeof body.expires_in === "number" ? body.expires_in : 3600,
      refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : undefined,
      scope: typeof body.scope === "string" ? body.scope : "",
      idToken: typeof body.id_token === "string" ? body.id_token : undefined,
    };
  }

  const cal = (id: string) => encodeURIComponent(id);

  return {
    async exchangeCode({ code, verifier, redirectUri }) {
      const res = await form(TOKEN_URL, {
        code,
        code_verifier: verifier,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      });
      return tokens((await res.json()) as Record<string, unknown>);
    },
    async refreshAccessToken(refreshToken) {
      const res = await form(TOKEN_URL, {
        refresh_token: refreshToken,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "refresh_token",
      });
      return tokens((await res.json()) as Record<string, unknown>);
    },
    async revokeToken(token) {
      await form(REVOKE_URL, { token });
    },
    createCalendar: (at, input) => api(at, "/calendars", { method: "POST", body: JSON.stringify(input) }),
    getCalendar: (at, id) => api(at, `/calendars/${cal(id)}`),
    insertEvent: (at, id, body) =>
      api<GoogleEvent>(at, `/calendars/${cal(id)}/events?${SILENT}`, { method: "POST", body: JSON.stringify(body) }),
    getEvent: (at, id, eventId) => api<GoogleEvent>(at, `/calendars/${cal(id)}/events/${cal(eventId)}`),
    updateEvent: (at, id, eventId, body, ifMatch) =>
      api<GoogleEvent>(at, `/calendars/${cal(id)}/events/${cal(eventId)}?${SILENT}`, { method: "PUT", body: JSON.stringify(body), ifMatch }),
    async deleteEvent(at, id, eventId) {
      await api(at, `/calendars/${cal(id)}/events/${cal(eventId)}?${SILENT}`, { method: "DELETE" });
    },
    listEvents(at, id, { syncToken, pageToken }) {
      const q = new URLSearchParams({ maxResults: "250" });
      if (syncToken) q.set("syncToken", syncToken);
      if (pageToken) q.set("pageToken", pageToken);
      return api<EventPage>(at, `/calendars/${cal(id)}/events?${q.toString()}`);
    },
    async watchEvents(at, id, input) {
      const res = await api<{ resourceId: string; expiration?: string }>(at, `/calendars/${cal(id)}/events/watch`, {
        method: "POST",
        body: JSON.stringify({
          id: input.id,
          type: "web_hook",
          address: input.address,
          token: input.token,
          params: { ttl: String(input.ttlSeconds) },
        }),
      });
      return { resourceId: res.resourceId, expiration: Number(res.expiration ?? Date.now() + input.ttlSeconds * 1000) };
    },
    async stopChannel(at, input) {
      await api(at, "/channels/stop", { method: "POST", body: JSON.stringify(input) });
    },
    async freeBusy(at, { timeMin, timeMax, timeZone, calendarId }) {
      const res = await api<{ calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason?: string }[] }> }>(
        at,
        "/freeBusy",
        { method: "POST", body: JSON.stringify({ timeMin, timeMax, timeZone, items: [{ id: calendarId }] }) }
      );
      const entry = res.calendars?.[calendarId];
      return { busy: entry?.busy ?? [], errors: (entry?.errors ?? []).map((e) => e.reason ?? "unknown") };
    },
  };
}
