import { describe, expect, it } from "vitest";

import type { GoogleEvent } from "@/integrations/google-calendar/types";

import { allowedTransitions, addDaysIso, resolveTimeRange, utcToZoned, zonedToUtc } from "../domain";
import { buildEventBody, calendarEventId, changedInGoogle, commitmentKey, readRemote, replaceManagedFields, sameCommitment } from "../google-event";

describe("Buenos Aires time", () => {
  it("converts wall time both ways regardless of the process time zone", () => {
    expect(zonedToUtc("2026-03-01", "00:00")?.toISOString()).toBe("2026-03-01T03:00:00.000Z");
    expect(utcToZoned(new Date("2026-03-01T02:59:00Z"))).toEqual({ date: "2026-02-28", time: "23:59" });
    expect(zonedToUtc("2025-02-29", "10:00")).toBeNull();
    expect(zonedToUtc("2026-01-01", "24:00")).toBeNull();
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("requires a positive duration of at most 12 hours", () => {
    expect(resolveTimeRange({ date: "2026-10-20", startTime: "10:00", endTime: "10:30" }).ok).toBe(true);
    expect(resolveTimeRange({ date: "2026-10-20", startTime: "10:30", endTime: "10:00" })).toMatchObject({ ok: false });
    expect(resolveTimeRange({ date: "2026-10-20", startTime: "08:00", endTime: "20:01" })).toMatchObject({ ok: false });
  });
});

describe("status transitions", () => {
  const past = new Date("2026-10-01T10:00:00Z");
  const future = new Date("2026-11-01T10:00:00Z");
  const now = new Date("2026-10-15T10:00:00Z");
  it("only allows done / no-show once the appointment started", () => {
    expect(allowedTransitions("PROPOSED", past, now)).toEqual(["CONFIRMED", "CANCELLED"]);
    expect(allowedTransitions("CONFIRMED", future, now)).toEqual(["CANCELLED"]);
    expect(allowedTransitions("CONFIRMED", past, now)).toEqual(["DONE", "NO_SHOW", "CANCELLED"]);
    expect(allowedTransitions("DONE", past, now)).toEqual([]);
    expect(allowedTransitions("CANCELLED", past, now)).toEqual([]);
  });
});

describe("Google event", () => {
  const appt = {
    id: "0b0e5c55-0000-4000-8000-000000000001",
    type: "MEETING" as const,
    status: "CONFIRMED" as const,
    title: "Reunión cotización Pérez",
    startsAt: new Date("2026-10-20T13:00:00Z"),
    endsAt: new Date("2026-10-20T14:00:00Z"),
    location: "Cabildo 1000",
    version: 3,
  };

  it("uses deterministic base32hex ids", () => {
    const id = calendarEventId(appt.id, "c1");
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(calendarEventId(appt.id, "c1")).toBe(id);
    expect(calendarEventId(appt.id, "c2")).not.toBe(id);
  });

  it("carries only the commitment and a CRM link, never invitees", () => {
    const body = buildEventBody(appt, "https://crm.example/");
    expect(Object.keys(body).sort()).toEqual(["description", "end", "extendedProperties", "location", "reminders", "start", "status", "summary"]);
    expect(body.description).toContain("https://crm.example/admin/agenda/0b0e5c55");
    expect(body.start).toEqual({ dateTime: "2026-10-20T13:00:00.000Z", timeZone: "America/Argentina/Buenos_Aires" });
    expect(body.extendedProperties.private).toEqual({ crmAppointmentId: appt.id, crmVersion: "3" });
  });

  it("reads remote changes and flags what the CRM cannot represent", () => {
    expect(readRemote({ id: "x", status: "cancelled" }, 720)).toEqual({ kind: "cancelled" });
    expect(readRemote({ id: "x", recurrence: ["RRULE:FREQ=DAILY"], start: { dateTime: "2026-10-20T13:00:00Z" }, end: { dateTime: "2026-10-20T14:00:00Z" }, summary: "a" }, 720)).toEqual({ kind: "unsupported", reason: "RECURRING" });
    expect(readRemote({ id: "x", start: { date: "2026-10-20" }, end: { date: "2026-10-21" }, summary: "a" }, 720)).toEqual({ kind: "unsupported", reason: "ALL_DAY" });
    expect(readRemote({ id: "x", start: { dateTime: "2026-10-20T13:00:00Z" }, end: { dateTime: "2026-10-21T13:00:00Z" }, summary: "a" }, 720)).toEqual({ kind: "unsupported", reason: "INVALID" });
    const timed = readRemote({ id: "x", start: { dateTime: "2026-10-20T10:00:00-03:00" }, end: { dateTime: "2026-10-20T11:00:00-03:00" }, summary: " Reunión cotización Pérez ", location: "Cabildo 1000" }, 720);
    expect(timed.kind === "timed" && sameCommitment(appt, timed)).toBe(true);
  });

  describe("update body", () => {
    const header = "Reunión · Confirmada — Opciones de Salud CRM";
    const link = "Ver en el CRM (requiere iniciar sesión): https://crm.example/admin/agenda/0b0e5c55-0000-4000-8000-000000000001";
    const remote = {
      id: "crmabc",
      etag: '"7"',
      kind: "calendar#event",
      htmlLink: "https://www.google.com/calendar/event?eid=x",
      created: "2026-10-01T10:00:00Z",
      updated: "2026-10-02T10:00:00Z",
      creator: { email: "agente@onlinesalud.com.ar" },
      organizer: { email: "crm-1@group.calendar.google.com", self: true },
      iCalUID: "crmabc@google.com",
      sequence: 2,
      status: "confirmed" as const,
      summary: "Reunión cotización Pérez",
      description: `${header}\n${link}\nLlevar la cotización impresa.`,
      location: "Cabildo 1000",
      start: { dateTime: "2026-10-20T10:00:00-03:00", timeZone: "America/Argentina/Buenos_Aires" },
      end: { dateTime: "2026-10-20T11:00:00-03:00", timeZone: "America/Argentina/Buenos_Aires" },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 90 }] },
      attendees: [{ email: "socio@onlinesalud.com.ar", responseStatus: "accepted" }],
      colorId: "11",
      transparency: "transparent",
      visibility: "private",
      attachments: [{ fileUrl: "https://drive.google.com/x", title: "plano" }],
      extendedProperties: { private: { crmAppointmentId: appt.id, crmVersion: "3", otraApp: "y" }, shared: { otraApp: "x" } },
    };

    it("replaces only the CRM fields and carries everything else over", () => {
      const moved = { ...appt, title: "Reunión reprogramada", status: "DONE" as const, startsAt: new Date("2026-10-21T18:00:00Z"), endsAt: new Date("2026-10-21T19:30:00Z"), version: 4 };
      const body = replaceManagedFields(remote, moved);
      expect(body).toEqual({
        sequence: 2,
        status: "confirmed",
        summary: "Reunión reprogramada",
        description: `Reunión · Realizada — Opciones de Salud CRM\n${link}\nLlevar la cotización impresa.`,
        location: "Cabildo 1000",
        start: { dateTime: "2026-10-21T18:00:00.000Z", timeZone: "America/Argentina/Buenos_Aires" },
        end: { dateTime: "2026-10-21T19:30:00.000Z", timeZone: "America/Argentina/Buenos_Aires" },
        reminders: remote.reminders,
        attendees: remote.attendees,
        colorId: "11",
        transparency: "transparent",
        visibility: "private",
        attachments: remote.attachments,
        extendedProperties: { private: { crmAppointmentId: appt.id, crmVersion: "4", otraApp: "y" }, shared: { otraApp: "x" } },
      });
      // Never mutates what Google returned.
      expect(remote.attendees).toHaveLength(1);
    });

    it("leaves the description alone when the user replaced or removed the CRM line", () => {
      const own = replaceManagedFields({ ...remote, description: "Notas propias del agente" }, { ...appt, status: "DONE" });
      expect(own.description).toBe("Notas propias del agente");
      const withoutDescription: GoogleEvent = { ...remote };
      delete withoutDescription.description;
      expect("description" in replaceManagedFields(withoutDescription, appt)).toBe(false);
      // Google's editor may hand the text back as HTML.
      const html = replaceManagedFields({ ...remote, description: `${header}<br>${link}<br><b>ojo</b>` }, { ...appt, type: "MEETING" });
      expect(html.description).toBe(`Reunión · Confirmada — Opciones de Salud CRM<br>${link}<br><b>ojo</b>`);
    });

    it("clears the location from the CRM and drops recurrence and all-day dates when restoring", () => {
      const restored = replaceManagedFields(
        { ...remote, recurrence: ["RRULE:FREQ=WEEKLY"], start: { date: "2026-10-20" }, end: { date: "2026-10-21" } },
        { ...appt, location: null }
      );
      expect("location" in restored).toBe(false);
      expect("recurrence" in restored).toBe(false);
      expect(restored.start).toEqual({ dateTime: "2026-10-20T13:00:00.000Z", timeZone: "America/Argentina/Buenos_Aires" });
    });

    it("tells a Google edit of the commitment from an edit of other fields", () => {
      const agreed = commitmentKey(appt);
      const crmPending = { ...appt, title: "Cambio en el CRM" };
      expect(changedInGoogle(appt, agreed, crmPending)).toBe(false);
      expect(changedInGoogle({ ...appt, location: "Otra" }, agreed, crmPending)).toBe(true);
      expect(changedInGoogle(appt, null, crmPending)).toBe(true);
    });
  });
});
