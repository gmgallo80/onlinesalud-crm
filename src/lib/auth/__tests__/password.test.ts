import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../password";
import { isDemoAuthAllowed } from "@/lib/env";

describe("password hashing", () => {
  it("hashes and verifies a password", async () => {
    const hash = await hashPassword("OnlineSaludDemo2026!");
    expect(hash).not.toContain("OnlineSaludDemo2026!");
    expect(await verifyPassword("OnlineSaludDemo2026!", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});

describe("demo auth production guard", () => {
  it("exposes isDemoAuthAllowed helper", () => {
    // In test NODE_ENV is typically "test" — helper should respect DEMO_AUTH_ENABLED
    expect(typeof isDemoAuthAllowed()).toBe("boolean");
  });
});
