/**
 * What the CRM writes to Google and how it reads it back. Only the commitment
 * travels: title, time, location, type, status and a CRM link that still
 * requires login. Never notes, outcome, contact data, documents, commissions,
 * ficha tokens or chat history. The CRM never adds attendees and every write
 * goes with sendUpdates=none, so saving never invites or notifies anyone.
 * Updates preserve whatever the user set in Google outside those fields.
 */
import { createHash } from "crypto";

import type { EventReplace, EventWrite, GoogleEvent } from "@/integrations/google-calendar/types";
import { APP_TIME_ZONE } from "@/lib/datetime";

import { STATUS_LABELS, TYPE_LABELS, type AppointmentStatus, type AppointmentType } from "./domain";

export type EventSource = {
  id: string;
  type: AppointmentType;
  status: AppointmentStatus;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  version: number;
};

/** Deterministic, base32hex-safe (a-v, 0-9) event id: retries never duplicate. */
export function calendarEventId(appointmentId: string, connectionId: string): string {
  return `crm${createHash("sha256").update(`${appointmentId}:${connectionId}`).digest("hex").slice(0, 40)}`;
}

export function appointmentUrl(appUrl: string, id: string): string {
  return `${appUrl.replace(/\/$/, "")}/admin/agenda/${id}`;
}

function descriptionHeader(a: Pick<EventSource, "type" | "status">): string {
  return `${TYPE_LABELS[a.type]} · ${STATUS_LABELS[a.status]} — Opciones de Salud CRM`;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alternatives = (labels: Record<string, string>) => Object.values(labels).map(escape).join("|");
/** The CRM line Google may hand back as plain text or as HTML after an edit in its UI. */
const HEADER_AT_START = new RegExp(`^(?:${alternatives(TYPE_LABELS)}) · (?:${alternatives(STATUS_LABELS)}) — (?:Opciones de Salud|ON BROKER) CRM(?=\\n|<br|$)`);

export function buildEventBody(a: EventSource, appUrl: string, eventId?: string): EventWrite {
  const body: EventWrite = {
    summary: a.title,
    description: `${descriptionHeader(a)}\nVer en el CRM (requiere iniciar sesión): ${appointmentUrl(appUrl, a.id)}`,
    status: "confirmed",
    start: { dateTime: a.startsAt.toISOString(), timeZone: APP_TIME_ZONE },
    end: { dateTime: a.endsAt.toISOString(), timeZone: APP_TIME_ZONE },
    reminders: { useDefault: true },
    extendedProperties: { private: { crmAppointmentId: a.id, crmVersion: String(a.version) } },
  };
  if (a.location) body.location = a.location;
  if (eventId) body.id = eventId;
  return body;
}

/** Server-owned fields: sending them back is pointless and some are only writable on import. */
const SERVER_FIELDS = [
  "id",
  "etag",
  "kind",
  "htmlLink",
  "created",
  "updated",
  "creator",
  "organizer",
  "iCalUID",
  "recurringEventId",
  "originalStartTime",
  "hangoutLink",
  "privateCopy",
  "locked",
] as const;

/**
 * Body for events.update built from the event as Google has it now. Only the
 * CRM-managed fields change: title, start, end, location, status, the CRM line
 * of the description and our private properties. Reminders, attendees, the
 * rest of the description, colors, attachments, conference data, visibility
 * and properties of other apps are carried over as they are; the CRM never
 * adds attendees. Recurrence is dropped because a synced appointment is a
 * single event (it only exists remotely when restoring over Google's version).
 */
export function replaceManagedFields(remote: GoogleEvent, a: EventSource): EventReplace {
  const kept: Record<string, unknown> = structuredClone(remote);
  for (const field of SERVER_FIELDS) delete kept[field];
  delete kept.recurrence;
  delete kept.location;
  delete kept.description;
  const body: EventReplace = {
    ...kept,
    summary: a.title,
    status: "confirmed",
    start: { dateTime: a.startsAt.toISOString(), timeZone: APP_TIME_ZONE },
    end: { dateTime: a.endsAt.toISOString(), timeZone: APP_TIME_ZONE },
    extendedProperties: {
      ...remote.extendedProperties,
      private: { ...remote.extendedProperties?.private, crmAppointmentId: a.id, crmVersion: String(a.version) },
    },
  };
  if (a.location) body.location = a.location;
  // The user may have written their own notes: only our header line is refreshed. If they removed it, the text is theirs.
  if (remote.description !== undefined) body.description = remote.description.replace(HEADER_AT_START, descriptionHeader(a));
  return body;
}

export type RemoteCommitment =
  | { kind: "cancelled" }
  | { kind: "unsupported"; reason: "ALL_DAY" | "RECURRING" | "INVALID" }
  | { kind: "timed"; title: string; startsAt: Date; endsAt: Date; location: string | null };

export function readRemote(event: GoogleEvent, maxMinutes: number): RemoteCommitment {
  if (event.status === "cancelled") return { kind: "cancelled" };
  if (event.recurrence?.length || event.recurringEventId) return { kind: "unsupported", reason: "RECURRING" };
  if (event.start?.date || event.end?.date) return { kind: "unsupported", reason: "ALL_DAY" };
  const startsAt = event.start?.dateTime ? new Date(event.start.dateTime) : null;
  const endsAt = event.end?.dateTime ? new Date(event.end.dateTime) : null;
  const title = (event.summary ?? "").trim();
  if (!startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return { kind: "unsupported", reason: "INVALID" };
  }
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (minutes <= 0 || minutes > maxMinutes || !title || title.length > 160) return { kind: "unsupported", reason: "INVALID" };
  const location = (event.location ?? "").trim().slice(0, 300) || null;
  return { kind: "timed", title, startsAt, endsAt, location };
}

type Commitment = { title: string; startsAt: Date; endsAt: Date; location: string | null };

export function commitmentKey(c: Commitment): string {
  const parts = [c.title, c.startsAt.toISOString(), c.endsAt.toISOString(), c.location ?? ""];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

/**
 * Whether Google's title/time/location moved away from what both sides last
 * agreed on. Edits of reminders, guests or notes alone are not conflicts.
 * Without a baseline (never agreed yet) it falls back to comparing with the CRM.
 */
export function changedInGoogle(remote: Commitment, baseline: string | null, crm: Commitment): boolean {
  return baseline ? commitmentKey(remote) !== baseline : !sameCommitment(crm, remote);
}

export function sameCommitment(
  a: { title: string; startsAt: Date; endsAt: Date; location: string | null },
  r: { title: string; startsAt: Date; endsAt: Date; location: string | null }
): boolean {
  return (
    a.title === r.title &&
    a.startsAt.getTime() === r.startsAt.getTime() &&
    a.endsAt.getTime() === r.endsAt.getTime() &&
    (a.location ?? "") === (r.location ?? "")
  );
}
