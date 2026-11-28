import { describe, expect, it } from "vitest";

import { normalizePhone } from "@/lib/utils";
import {
  aiReplyLooksLikeForbiddenPrice,
  detectNeedsHuman,
  isWithinBusinessHours,
  shouldAIAutoReply,
} from "@/services/ai-assistant";
import {
  isWithinWhatsAppSession,
  resolveWhatsAppIntegrationStatus,
} from "@/services/whatsapp-inbound";
import { MockWhatsAppClient } from "@/integrations/whatsapp/mock-client";

describe("normalizePhone Argentina", () => {
  it("collapses AR formats to same E.164 mobile", () => {
    const a = normalizePhone("+54911 1234-5678");
    const b = normalizePhone("541112345678");
    const c = normalizePhone("01112345678");
    const d = normalizePhone("1112345678");
    expect(a).toBe("5491112345678");
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(d).toBe(a);
  });

  it("maps historical 11 15 local format to Meta wa_id canonical", () => {
    // Prod bug: landing stored 111531778707; Meta sends 5491131778707
    expect(normalizePhone("111531778707")).toBe("5491131778707");
    expect(normalizePhone("5491131778707")).toBe("5491131778707");
    expect(normalizePhone("011 15 3177-8707")).toBe("5491131778707");
  });
});

describe("WhatsApp session window", () => {
  it("is within 24h of last customer message", () => {
    const now = new Date("2026-09-16T15:00:00.000Z");
    const recent = new Date("2026-09-16T10:00:00.000Z");
    const old = new Date("2026-09-14T15:00:00.000Z");
    expect(isWithinWhatsAppSession(recent, now)).toBe(true);
    expect(isWithinWhatsAppSession(old, now)).toBe(false);
    expect(isWithinWhatsAppSession(null, now)).toBe(false);
  });
});

describe("WhatsApp integration status", () => {
  it("returns MOCK when not live", () => {
    expect(
      resolveWhatsAppIntegrationStatus({ mode: "mock" }).status
    ).toBe("MOCK");
  });

  it("returns NOT_CONFIGURED when live missing token", () => {
    expect(
      resolveWhatsAppIntegrationStatus({
        mode: "live",
        phoneNumberId: "123",
      }).status
    ).toBe("NOT_CONFIGURED");
  });

  it("returns ERROR when live missing app secret", () => {
    const result = resolveWhatsAppIntegrationStatus({
      mode: "live",
      phoneNumberId: "123",
      accessToken: "tok",
    });
    expect(result.status).toBe("ERROR");
    expect(result.detail).toMatch(/META_APP_SECRET/);
  });

  it("returns CONNECTED when live fully configured", () => {
    expect(
      resolveWhatsAppIntegrationStatus({
        mode: "live",
        phoneNumberId: "123",
        accessToken: "tok",
        appSecret: "sec",
      }).status
    ).toBe("CONNECTED");
  });
});

describe("Mock WhatsApp client send", () => {
  it("returns mocked status with message id", async () => {
    const client = new MockWhatsAppClient("verify");
    const result = await client.sendText({
      to: "5491112345678",
      body: "Hola desde CRM",
    });
    expect(result.status).toBe("mocked");
    expect(result.messageId).toMatch(/^mock_/);
  });
});

describe("webhook parse idempotency helper", () => {
  it("parses Cloud API shaped payload", () => {
    const client = new MockWhatsAppClient("verify");
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: "wamid.TEST1",
                    from: "5491112345678",
                    timestamp: "1710000000",
                    type: "text",
                    text: { body: "Hola" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const once = client.parseInbound(payload);
    const twice = client.parseInbound(payload);
    expect(once).toHaveLength(1);
    expect(twice[0].waMessageId).toBe(once[0].waMessageId);
  });
});

describe("AI human handoff rules", () => {
  it("detects needs human for asesor / salud / reclamos — not a plain quote request", () => {
    expect(detectNeedsHuman("Quiero cotizar una prepaga")).toBe(false);
    expect(detectNeedsHuman("¿Cuánto sale el plan?")).toBe(false);
    expect(detectNeedsHuman("Quiero hablar con un asesor")).toBe(true);
    expect(detectNeedsHuman("Tengo una preexistencia, ¿me cubren?")).toBe(true);
    expect(detectNeedsHuman("Ya soy socio y quiero dar de baja")).toBe(true);
    expect(detectNeedsHuman("Hola")).toBe(false);
  });

  it("blocks price / coverage-promise replies", () => {
    expect(aiReplyLooksLikeForbiddenPrice("El plan 210 te sale $85000 por mes")).toBe(true);
    expect(aiReplyLooksLikeForbiddenPrice("Te garantizo la cobertura desde el primer día")).toBe(true);
    expect(
      aiReplyLooksLikeForbiddenPrice(
        "Un asesor te va a enviar la cotización exacta según las edades"
      )
    ).toBe(false);
  });

  it("shouldAIAutoReply false when HUMAN_ACTIVE", async () => {
    const allowed = await shouldAIAutoReply(
      {} as never,
      "org",
      "HUMAN_ACTIVE"
    );
    expect(allowed).toBe(false);
  });
});

describe("business hours still works", () => {
  it("sunday closed", () => {
    const hours = {
      timezone: "America/Argentina/Buenos_Aires",
      days: {
        mon: { start: "09:00", end: "18:00" },
        sun: null,
      },
    };
    const sunday = new Date("2026-09-13T15:00:00.000Z");
    expect(isWithinBusinessHours(hours, sunday)).toBe(false);
  });
});
