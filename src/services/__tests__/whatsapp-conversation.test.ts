import { describe, expect, it } from "vitest";

import { normalizePhone } from "@/lib/utils";
import {
  buildInboxConversationUrl,
  isValidWhatsAppPhone,
} from "@/services/whatsapp-conversation";

describe("isValidWhatsAppPhone", () => {
  it("accepts normalized AR mobiles", () => {
    expect(isValidWhatsAppPhone("+54 9 11 1234-5678")).toBe(true);
    expect(isValidWhatsAppPhone("5491112345678")).toBe(true);
    expect(isValidWhatsAppPhone("01112345678")).toBe(true);
    expect(isValidWhatsAppPhone("1112345678")).toBe(true);
  });

  it("rejects empty or too-short phones", () => {
    expect(isValidWhatsAppPhone("")).toBe(false);
    expect(isValidWhatsAppPhone("abc")).toBe(false);
    expect(isValidWhatsAppPhone("123")).toBe(false);
    expect(isValidWhatsAppPhone("12345")).toBe(false);
  });

  it("normalizes equivalent formats to the same destination", () => {
    const variants = [
      "+54 9 11 5555-1234",
      "5491155551234",
      "01155551234",
      "1155551234",
    ];
    const normalized = variants.map((v) => normalizePhone(v));
    expect(new Set(normalized).size).toBe(1);
    expect(normalized[0]).toBe("5491155551234");
    for (const v of variants) {
      expect(isValidWhatsAppPhone(v)).toBe(true);
    }
  });
});

describe("buildInboxConversationUrl", () => {
  it("builds a refresh-survivable conversation deep link", () => {
    expect(buildInboxConversationUrl("conv-1")).toBe(
      "/admin/inbox?conversation=conv-1"
    );
  });

  it("preserves optional filtro and q", () => {
    expect(
      buildInboxConversationUrl("conv-1", { filtro: "mine", q: "palermo" })
    ).toBe("/admin/inbox?conversation=conv-1&filtro=mine&q=palermo");
  });

  it("omits filtro=all", () => {
    expect(buildInboxConversationUrl("conv-1", { filtro: "all" })).toBe(
      "/admin/inbox?conversation=conv-1"
    );
  });
});
