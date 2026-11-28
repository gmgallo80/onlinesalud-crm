/**
 * In-memory Google Calendar for tests. Mirrors the documented behaviour the
 * sync relies on: client-supplied ids (409 on reuse), etags with If-Match
 * (412), deleted events kept as "cancelled", sync tokens (410 when expired),
 * pagination, push channels and free/busy. No network.
 */
import type { GoogleCalendarConfig } from "../config";
import { GoogleApiError, type EventReplace, type EventWrite, type GoogleCalendarApi, type GoogleEvent, type GoogleTokenSet } from "../types";

type Stored = GoogleEvent & { seq: number };

export const TEST_CONFIG: GoogleCalendarConfig = {
  clientId: "test-client.apps.googleusercontent.com",
  clientSecret: "test-secret",
  tokenKey: Buffer.alloc(32, 7).toString("base64"),
  allowedDomain: "onlinesalud.com.ar",
  appUrl: "https://crm.example",
  redirectUri: "https://crm.example/api/integrations/google-calendar/callback",
  webhookUrl: null,
};

export type FakeIdentity = { sub: string; email: string; hd?: string; emailVerified?: boolean; scope?: string; refreshToken?: string | null };

export function idToken(claims: Record<string, unknown>): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${enc({ alg: "RS256" })}.${enc(claims)}.sig`;
}

export class FakeGoogle implements GoogleCalendarApi {
  calendars = new Map<string, Map<string, Stored>>();
  seq = 0;
  private calendarCount = 0;
  calls: { method: string; calendarId?: string; eventId?: string; body?: unknown; ifMatch?: string }[] = [];
  failures = new Map<string, GoogleApiError[]>();
  /** Methods that succeed at Google but whose response is lost (network). */
  lostResponses = new Map<string, number>();
  validRefresh = new Map<string, string>(); // refresh token -> granted scope
  revoked: string[] = [];
  nextIdentity: FakeIdentity | null = null;
  nextNonce = "";
  expiredSyncTokens = false;
  pageSize = 250;
  channels: { id: string; resourceId: string; token: string; calendarId: string; stopped: boolean }[] = [];
  busy = new Map<string, { start: string; end: string }[]>();
  /** Runs inside updateEvent after the first If-Match check: a person editing between our read and write. */
  beforeUpdate: ((event: Stored) => void) | null = null;
  private tokenCount = 0;

  constructor(readonly config: GoogleCalendarConfig = TEST_CONFIG) {}

  fail(method: keyof GoogleCalendarApi, err: GoogleApiError, times = 1) {
    this.failures.set(method, [...(this.failures.get(method) ?? []), ...Array(times).fill(err)]);
  }
  private check(method: string) {
    const queue = this.failures.get(method);
    if (queue?.length) throw queue.shift()!;
  }
  private lose(method: string) {
    const n = this.lostResponses.get(method) ?? 0;
    if (n > 0) {
      this.lostResponses.set(method, n - 1);
      throw new GoogleApiError("NETWORK", 0);
    }
  }
  private cal(id: string) {
    const c = this.calendars.get(id);
    if (!c) throw new GoogleApiError("NOT_FOUND", 404, "notFound");
    return c;
  }
  private bump(e: Stored) {
    e.seq = ++this.seq;
    e.etag = `"etag-${e.seq}"`;
    e.updated = new Date().toISOString();
  }
  /**
   * events.update is a full replacement: every writable field not in the body
   * is cleared, exactly like Google. Only server-owned fields survive.
   */
  private replace(target: Stored, body: EventWrite | EventReplace) {
    const kept = { id: target.id, seq: target.seq, created: target.created, creator: target.creator, organizer: target.organizer };
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, structuredClone(body), kept);
  }

  // ── OAuth ──
  async exchangeCode(input: { code: string; verifier: string; redirectUri: string }): Promise<GoogleTokenSet> {
    this.calls.push({ method: "exchangeCode" });
    this.check("exchangeCode");
    const id = this.nextIdentity;
    if (!id || input.code !== "good-code" || input.redirectUri !== this.config.redirectUri) throw new GoogleApiError("INVALID", 400, "invalid_grant");
    const scope = id.scope ?? "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.app.created";
    const refresh = id.refreshToken === null ? undefined : (id.refreshToken ?? `refresh-${++this.tokenCount}`);
    if (refresh) this.validRefresh.set(refresh, scope);
    return {
      accessToken: `access-${++this.tokenCount}`,
      expiresIn: 3600,
      refreshToken: refresh,
      scope,
      idToken: idToken({
        iss: "https://accounts.google.com",
        aud: this.config.clientId,
        exp: Math.floor(Date.now() / 1000) + 3600,
        nonce: this.nextNonce,
        sub: id.sub,
        email: id.email,
        email_verified: id.emailVerified ?? true,
        ...(id.hd === undefined ? { hd: id.email.split("@")[1] } : id.hd ? { hd: id.hd } : {}),
      }),
    };
  }
  async refreshAccessToken(refreshToken: string): Promise<GoogleTokenSet> {
    this.calls.push({ method: "refreshAccessToken" });
    this.check("refreshAccessToken");
    const scope = this.validRefresh.get(refreshToken);
    if (scope === undefined) throw new GoogleApiError("AUTH", 400, "invalid_grant");
    return { accessToken: `access-${++this.tokenCount}`, expiresIn: 3600, scope };
  }
  async revokeToken(token: string) {
    this.calls.push({ method: "revokeToken" });
    this.revoked.push(token);
    this.validRefresh.delete(token);
  }
  /** Simulates the user removing the app at myaccount.google.com. */
  revokeAll() {
    this.validRefresh.clear();
  }

  // ── Calendars ──
  async createCalendar(_at: string, input: { summary: string }) {
    this.calls.push({ method: "createCalendar", body: input });
    this.check("createCalendar");
    const id = `crm-${++this.calendarCount}@group.calendar.google.com`;
    this.calendars.set(id, new Map());
    return { id };
  }
  async getCalendar(_at: string, calendarId: string) {
    this.calls.push({ method: "getCalendar", calendarId });
    this.check("getCalendar");
    this.cal(calendarId);
    return { id: calendarId };
  }
  deleteCalendar(calendarId: string) {
    this.calendars.delete(calendarId);
  }

  // ── Events ──
  async insertEvent(_at: string, calendarId: string, body: EventWrite): Promise<GoogleEvent> {
    this.calls.push({ method: "insertEvent", calendarId, eventId: body.id, body });
    this.check("insertEvent");
    const c = this.cal(calendarId);
    if (!body.id || c.has(body.id)) throw new GoogleApiError("CONFLICT", 409, "duplicate");
    const e = { id: body.id, seq: 0, created: new Date().toISOString(), creator: { self: true }, organizer: { email: calendarId, self: true } } as Stored;
    this.replace(e, body);
    this.bump(e);
    c.set(e.id, e);
    this.lose("insertEvent");
    return { ...e };
  }
  async getEvent(_at: string, calendarId: string, eventId: string): Promise<GoogleEvent> {
    this.calls.push({ method: "getEvent", calendarId, eventId });
    this.check("getEvent");
    const e = this.cal(calendarId).get(eventId);
    if (!e) throw new GoogleApiError("NOT_FOUND", 404);
    return structuredClone(e);
  }
  async updateEvent(_at: string, calendarId: string, eventId: string, body: EventReplace, ifMatch: string | undefined): Promise<GoogleEvent> {
    this.calls.push({ method: "updateEvent", calendarId, eventId, body: structuredClone(body), ifMatch });
    this.check("updateEvent");
    const e = this.cal(calendarId).get(eventId);
    if (!e) throw new GoogleApiError("NOT_FOUND", 404);
    if (ifMatch && ifMatch !== e.etag) throw new GoogleApiError("PRECONDITION", 412, "conditionNotMet");
    this.beforeUpdate?.(e);
    if (ifMatch && ifMatch !== e.etag) throw new GoogleApiError("PRECONDITION", 412, "conditionNotMet");
    this.replace(e, body);
    this.bump(e);
    return structuredClone(e);
  }
  async deleteEvent(_at: string, calendarId: string, eventId: string) {
    this.calls.push({ method: "deleteEvent", calendarId, eventId });
    this.check("deleteEvent");
    const e = this.cal(calendarId).get(eventId);
    if (!e) throw new GoogleApiError("NOT_FOUND", 404);
    if (e.status === "cancelled") throw new GoogleApiError("GONE", 410, "deleted");
    e.status = "cancelled";
    this.bump(e);
  }
  async listEvents(_at: string, calendarId: string, input: { syncToken?: string; pageToken?: string }) {
    this.calls.push({ method: "listEvents", calendarId });
    this.check("listEvents");
    const c = this.cal(calendarId);
    if (input.syncToken && this.expiredSyncTokens) {
      this.expiredSyncTokens = false;
      throw new GoogleApiError("GONE", 410, "fullSyncRequired");
    }
    const since = input.syncToken ? Number(input.syncToken.replace("sync-", "")) : null;
    const all = [...c.values()]
      .filter((e) => (since === null ? e.status !== "cancelled" : e.seq > since))
      .sort((a, b) => a.seq - b.seq);
    const offset = input.pageToken ? Number(input.pageToken.replace("page-", "")) : 0;
    const items = all.slice(offset, offset + this.pageSize).map((e) => structuredClone(e));
    const more = offset + this.pageSize < all.length;
    return more ? { items, nextPageToken: `page-${offset + this.pageSize}` } : { items, nextSyncToken: `sync-${this.seq}` };
  }

  // ── What a person does in Google Calendar ──
  userEdit(calendarId: string, eventId: string, patch: Partial<GoogleEvent>) {
    const e = this.cal(calendarId).get(eventId)!;
    Object.assign(e, patch);
    this.bump(e);
  }
  userDelete(calendarId: string, eventId: string) {
    const e = this.cal(calendarId).get(eventId)!;
    e.status = "cancelled";
    this.bump(e);
  }
  userCreate(calendarId: string, event: Partial<GoogleEvent>) {
    const e = { id: `personal${++this.seq}`, status: "confirmed", ...event, seq: 0 } as Stored;
    this.bump(e);
    this.cal(calendarId).set(e.id, e);
    return e.id;
  }
  event(calendarId: string, eventId: string) {
    return this.calendars.get(calendarId)?.get(eventId);
  }
  liveEvents(calendarId: string) {
    return [...(this.calendars.get(calendarId)?.values() ?? [])].filter((e) => e.status !== "cancelled");
  }
  count(method: string) {
    return this.calls.filter((c) => c.method === method).length;
  }

  // ── Channels / free-busy ──
  async watchEvents(_at: string, calendarId: string, input: { id: string; token: string; address: string; ttlSeconds: number }) {
    this.calls.push({ method: "watchEvents", calendarId });
    this.check("watchEvents");
    const resourceId = `res-${input.id.slice(0, 8)}`;
    this.channels.push({ id: input.id, resourceId, token: input.token, calendarId, stopped: false });
    return { resourceId, expiration: Date.now() + input.ttlSeconds * 1000 };
  }
  async stopChannel(_at: string, input: { id: string; resourceId: string }) {
    this.calls.push({ method: "stopChannel" });
    const ch = this.channels.find((c) => c.id === input.id);
    if (ch) ch.stopped = true;
  }
  async freeBusy(_at: string, input: { timeMin: string; timeMax: string; calendarId: string }) {
    this.calls.push({ method: "freeBusy", calendarId: input.calendarId });
    this.check("freeBusy");
    const busy = (this.busy.get(input.calendarId) ?? []).filter((b) => b.start < input.timeMax && b.end > input.timeMin);
    return { busy, errors: [] };
  }
}
