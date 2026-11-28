import { afterEach, describe, expect, it, vi } from "vitest";

import {
  APP_TIME_ZONE,
  formatDate,
  formatDateTime,
  formatDayMonth,
  formatTime,
  formatWeekdayDateTime,
  isSameZonedDay,
} from "@/lib/datetime";

/** "Enviada" event as stored in production (lead 7ad5d375…), UTC instant. */
const SENT_EVENT_AT = "2026-10-02T03:00:57.000Z";

describe("datetime (Buenos Aires display)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to America/Argentina/Buenos_Aires", () => {
    expect(APP_TIME_ZONE).toBe("America/Argentina/Buenos_Aires");
  });

  it("shows the stored event at the same BA time in Activity and History", () => {
    expect(formatDateTime(SENT_EVENT_AT)).toBe("02/10/2026, 00:00");
    expect(formatDateTime(new Date(SENT_EVENT_AT))).toBe("02/10/2026, 00:00");
    expect(formatDateTime(SENT_EVENT_AT, { seconds: true })).toBe(
      "02/10/2026, 00:00:57"
    );
  });

  it("uses the BA calendar day when UTC is already on the next day", () => {
    const at = "2026-10-02T02:30:00.000Z";
    expect(formatDateTime(at)).toBe("01/10/2026, 23:30");
    expect(formatDate(at)).toBe("01/10/2026");
    expect(formatDayMonth(at)).toBe("01/10");
    expect(formatTime(at)).toBe("23:30");
    expect(formatWeekdayDateTime(at)).toBe("jue 01/10 · 23:30");
    expect(isSameZonedDay(at, "2026-10-01T12:00:00.000Z")).toBe(true);
    expect(isSameZonedDay(at, "2026-10-02T12:00:00.000Z")).toBe(false);
    expect(isSameZonedDay(at, "2026-10-02T12:00:00.000Z", "UTC")).toBe(true);
  });

  it("renders midnight as 00, not 24", () => {
    expect(formatTime("2026-10-02T03:00:00.000Z")).toBe("00:00");
  });

  it("does not depend on the process time zone", () => {
    vi.stubEnv("TZ", "UTC");
    expect(formatDateTime(SENT_EVENT_AT)).toBe("02/10/2026, 00:00");
    vi.stubEnv("TZ", "Asia/Tokyo");
    expect(formatDateTime(SENT_EVENT_AT)).toBe("02/10/2026, 00:00");
  });

  it("respects an explicit zone", () => {
    expect(formatDateTime(SENT_EVENT_AT, { timeZone: "UTC" })).toBe(
      "02/10/2026, 03:00"
    );
;
  });

  it("returns empty string for missing or invalid input", () => {
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime(undefined)).toBe("");
    expect(formatDateTime("")).toBe("");
    expect(formatDate("not a date")).toBe("");
    expect(formatWeekdayDateTime(null)).toBe("");
  });
});
