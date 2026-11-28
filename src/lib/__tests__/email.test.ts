import { describe, expect, it } from "vitest";

import { normalizeEmail } from "@/lib/email";

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Juan.Perez@Example.COM ")).toBe("juan.perez@example.com");
  });

  it("maps empty / whitespace / missing to null", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });

  it("keeps the local part otherwise intact (no dedupe semantics)", () => {
    expect(normalizeEmail("a+tag@onlinesalud.com.ar")).toBe("a+tag@onlinesalud.com.ar");
    expect(normalizeEmail("a.b@onlinesalud.com.ar")).toBe("a.b@onlinesalud.com.ar");
  });
});
