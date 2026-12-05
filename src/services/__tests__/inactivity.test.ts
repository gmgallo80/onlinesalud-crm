import { describe, expect, it } from "vitest";

import { DEFAULT_INACTIVITY_RULES, normalizeInactivityRules } from "@/services/inactivity";

describe("inactivity rules", () => {
  it("falls back to defaults for missing or invalid values", () => {
    expect(normalizeInactivityRules(null)).toEqual(DEFAULT_INACTIVITY_RULES);
    expect(normalizeInactivityRules({ contactedDays: 0, quotedDays: "x", enabled: "yes" })).toEqual(DEFAULT_INACTIVITY_RULES);
  });

  it("keeps valid values", () => {
    expect(normalizeInactivityRules({ enabled: false, contactedDays: 7, quotedDays: 20, noResponseArchiveDays: 10, lostArchiveDays: 90 })).toEqual({
      enabled: false, contactedDays: 7, quotedDays: 20, noResponseArchiveDays: 10, lostArchiveDays: 90,
    });
  });
});
