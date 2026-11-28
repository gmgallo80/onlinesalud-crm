import { describe, expect, it } from "vitest";

import { displayPhone, normalizePhone } from "@/lib/phone";

const CANONICAL = "5491131778707";

describe("normalizePhone — Argentine WhatsApp canonical", () => {
  it.each([
    ["1131778707", CANONICAL],
    ["01131778707", CANONICAL],
    ["0111531778707", CANONICAL],
    ["+5491131778707", CANONICAL],
    ["5491131778707", CANONICAL],
    ["11 3177-8707", CANONICAL],
    ["011 3177-8707", CANONICAL],
    ["011 15 3177-8707", CANONICAL],
    ["+54 9 11 3177-8707", CANONICAL],
    ["54 9 11 3177-8707", CANONICAL],
    ["(011) 15-3177-8707", CANONICAL],
    ["111531778707", CANONICAL], // prod Gerardo Gallo malformed storage
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("is idempotent", () => {
    const variants = [
      "11 3177-8707",
      "011 15 3177-8707",
      "111531778707",
      CANONICAL,
    ];
    for (const v of variants) {
      const once = normalizePhone(v);
      expect(normalizePhone(once)).toBe(once);
      expect(once).toBe(CANONICAL);
    }
  });

  it("does not mangle non-AR international numbers", () => {
    expect(normalizePhone("+1 (415) 555-2671")).toBe("14155552671");
    expect(normalizePhone("14155552671")).toBe("14155552671");
    expect(normalizePhone("+44 20 7946 0958")).toBe("442079460958");
  });

  it("returns empty for empty / non-digit input", () => {
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("   ")).toBe("");
    expect(normalizePhone("abc")).toBe("");
  });
});

describe("displayPhone", () => {
  it("formats AR CABA mobiles for UI only", () => {
    expect(displayPhone(CANONICAL)).toBe("+54 9 11 3177-8707");
    expect(displayPhone("11 3177-8707")).toBe("+54 9 11 3177-8707");
    expect(displayPhone("111531778707")).toBe("+54 9 11 3177-8707");
  });

  it("is never used as identity — normalize then compare", () => {
    const a = displayPhone("1131778707");
    const b = displayPhone("+54 9 11 3177-8707");
    expect(a).toBe(b);
    expect(normalizePhone(a)).toBe(CANONICAL);
  });
});
