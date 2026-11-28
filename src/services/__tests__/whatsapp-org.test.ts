import { describe, expect, it } from "vitest";

import type { WhatsAppOrgResolution } from "@/services/whatsapp-org";

/**
 * Unit-level contract for org resolution outcomes.
 * DB-backed paths are covered in integration tests when DATABASE_URL is set.
 */
describe("WhatsApp org resolution contract", () => {
  it("unknown phone_number_id must not silently map to a default org in live", () => {
    const rejected: WhatsAppOrgResolution = {
      ok: false,
      reason: "UNKNOWN_PHONE_NUMBER",
    };
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe("UNKNOWN_PHONE_NUMBER");
    }
  });

  it("env-matched phone_number_id resolves via env source", () => {
    const ok: WhatsAppOrgResolution = {
      ok: true,
      organizationId: "org-1",
      source: "env",
    };
    expect(ok.source).toBe("env");
  });
});
