export type GoogleTokenSet = {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  /** Space separated scopes actually granted (users may deselect some). */
  scope: string;
  idToken?: string;
};

export type EventDateTime = { dateTime?: string; date?: string; timeZone?: string };

export type GoogleEvent = {
  id: string;
  etag?: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  description?: string;
  location?: string;
  start?: EventDateTime;
  end?: EventDateTime;
  recurrence?: string[];
  recurringEventId?: string;
  updated?: string;
  reminders?: { useDefault?: boolean; overrides?: { method: string; minutes: number }[] };
  attendees?: { email?: string; [field: string]: unknown }[];
  extendedProperties?: { private?: Record<string, string>; shared?: Record<string, string> };
  /** Everything else Google returns (colors, attachments, conference data…), carried over untouched. */
  [field: string]: unknown;
};

/**
 * Full resource for events.update (PUT): the event as Google returned it with
 * only the CRM-managed fields replaced. Anything omitted would be cleared.
 */
export type EventReplace = {
  summary: string;
  status: "confirmed";
  start: EventDateTime;
  end: EventDateTime;
  description?: string;
  location?: string;
  extendedProperties: { private: Record<string, string>; shared?: Record<string, string> };
  [field: string]: unknown;
};

export type EventWrite = {
  id?: string;
  summary: string;
  description: string;
  location?: string;
  status: "confirmed";
  start: EventDateTime;
  end: EventDateTime;
  reminders: { useDefault: boolean };
  extendedProperties: { private: Record<string, string> };
};

export type EventPage = { items: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string };

export type GoogleErrorKind =
  | "AUTH"
  | "SCOPE"
  | "FORBIDDEN"
  | "RATE_LIMIT"
  | "NOT_FOUND"
  | "GONE"
  | "CONFLICT"
  | "PRECONDITION"
  | "INVALID"
  | "SERVER"
  | "NETWORK"
  | "CONFIG";

export class GoogleApiError extends Error {
  constructor(
    readonly kind: GoogleErrorKind,
    readonly status: number,
    readonly reason: string = ""
  ) {
    super(`Google ${kind} (${status}${reason ? ` ${reason}` : ""})`);
    this.name = "GoogleApiError";
  }
  get retryable(): boolean {
    return this.kind === "RATE_LIMIT" || this.kind === "SERVER" || this.kind === "NETWORK";
  }
}

/**
 * Everything the CRM asks from Google. The live implementation uses fetch
 * against the documented REST endpoints; tests inject a fake.
 */
export interface GoogleCalendarApi {
  exchangeCode(input: { code: string; verifier: string; redirectUri: string }): Promise<GoogleTokenSet>;
  refreshAccessToken(refreshToken: string): Promise<GoogleTokenSet>;
  revokeToken(token: string): Promise<void>;
  createCalendar(accessToken: string, input: { summary: string; timeZone: string }): Promise<{ id: string }>;
  getCalendar(accessToken: string, calendarId: string): Promise<{ id: string }>;
  insertEvent(accessToken: string, calendarId: string, body: EventWrite): Promise<GoogleEvent>;
  getEvent(accessToken: string, calendarId: string, eventId: string): Promise<GoogleEvent>;
  updateEvent(accessToken: string, calendarId: string, eventId: string, body: EventReplace, ifMatch: string | undefined): Promise<GoogleEvent>;
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>;
  listEvents(accessToken: string, calendarId: string, input: { syncToken?: string; pageToken?: string }): Promise<EventPage>;
  watchEvents(
    accessToken: string,
    calendarId: string,
    input: { id: string; token: string; address: string; ttlSeconds: number }
  ): Promise<{ resourceId: string; expiration: number }>;
  stopChannel(accessToken: string, input: { id: string; resourceId: string }): Promise<void>;
  freeBusy(
    accessToken: string,
    input: { timeMin: string; timeMax: string; timeZone: string; calendarId: string }
  ): Promise<{ busy: { start: string; end: string }[]; errors: string[] }>;
}
