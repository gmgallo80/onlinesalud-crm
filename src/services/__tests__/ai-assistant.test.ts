import { describe, expect, it } from "vitest";
import {
  isWithinBusinessHours,
} from "../ai-assistant";

describe("isWithinBusinessHours", () => {
  const hours = {
    timezone: "America/Argentina/Buenos_Aires",
    days: {
      mon: { start: "09:00", end: "18:00" },
      tue: { start: "09:00", end: "18:00" },
      wed: { start: "09:00", end: "18:00" },
      thu: { start: "09:00", end: "18:00" },
      fri: { start: "09:00", end: "18:00" },
      sat: null,
      sun: null,
    },
  };

  it("returns false on Sunday", () => {
    // 2026-09-13 was a Sunday — use a known Sunday in BA
    const sunday = new Date("2026-09-13T15:00:00.000Z"); // ~12:00 ART
    expect(isWithinBusinessHours(hours, sunday)).toBe(false);
  });

  it("returns true on weekday midday ART", () => {
    // Monday 2026-09-14 15:00 UTC = 12:00 ART
    const mondayNoon = new Date("2026-09-14T15:00:00.000Z");
    expect(isWithinBusinessHours(hours, mondayNoon)).toBe(true);
  });

  it("returns false late evening ART", () => {
    // Monday 23:00 ART = Tuesday 02:00 UTC
    const late = new Date("2026-09-15T02:00:00.000Z");
    expect(isWithinBusinessHours(hours, late)).toBe(false);
  });
});
