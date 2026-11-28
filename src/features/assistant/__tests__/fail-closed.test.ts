import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_ASSISTANT_ORG_SETTINGS,
  parseAssistantOrgSettings,
  resolveEffectiveAiMode,
  shouldAutoSendWhatsApp,
  shouldCreateSuggestion,
} from "@/features/assistant";
import * as settingsStore from "@/features/assistant/settings-store";
import { processInboundForAI } from "@/services/ai-assistant";

describe("fail-closed AI_MODE defaults", () => {
  it("A) sin settings ⇒ AI_MODE efectivo = OFF", () => {
    expect(DEFAULT_ASSISTANT_ORG_SETTINGS.aiMode).toBe("OFF");
    expect(parseAssistantOrgSettings(null).aiMode).toBe("OFF");
    expect(parseAssistantOrgSettings(undefined).aiMode).toBe("OFF");
    expect(parseAssistantOrgSettings({}).aiMode).toBe("OFF");
    expect(resolveEffectiveAiMode(undefined)).toBe("OFF");
    expect(resolveEffectiveAiMode(null)).toBe("OFF");
    expect(resolveEffectiveAiMode("")).toBe("OFF");
    expect(resolveEffectiveAiMode("AUTO")).toBe("OFF");
  });

  it("C) AI_MODE=OFF + mock semantics ⇒ NO auto reply", () => {
    expect(shouldAutoSendWhatsApp("OFF", false)).toBe(false);
    expect(shouldAutoSendWhatsApp("OFF", true)).toBe(false);
    expect(shouldCreateSuggestion("OFF", false)).toBe(false);
    expect(shouldCreateSuggestion("OFF", true)).toBe(false);
  });

  it("D) sin provider configurado no implica auto-reply (OFF default)", () => {
    const mode = parseAssistantOrgSettings(null).aiMode;
    expect(mode).toBe("OFF");
    expect(shouldAutoSendWhatsApp(mode, false)).toBe(false);
  });

  it("E) AUTO_AFTER_HOURS solo con configuración explícita", () => {
    expect(parseAssistantOrgSettings({}).aiMode).not.toBe("AUTO_AFTER_HOURS");
    expect(
      parseAssistantOrgSettings({ aiMode: "AUTO_AFTER_HOURS" }).aiMode
    ).toBe("AUTO_AFTER_HOURS");
    expect(shouldAutoSendWhatsApp("AUTO_AFTER_HOURS", false)).toBe(true);
    expect(shouldAutoSendWhatsApp("AUTO_AFTER_HOURS", true)).toBe(false);
  });

  it("F) error al leer configuración NO cae a AUTO_AFTER_HOURS", async () => {
    const db = {
      select: () => {
        throw new Error("db_down");
      },
    };
    const settings = await settingsStore.getAssistantOrgSettings(
      db as never,
      "org-any"
    );
    expect(settings.aiMode).toBe("OFF");
    expect(settings.aiMode).not.toBe("AUTO_AFTER_HOURS");
  });
});

describe("fail-closed processInboundForAI with AI_MODE=OFF", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("B) OFF + inbound text ⇒ no AI generation / no WhatsApp auto-send", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "OFF",
    });

    const insertValues = vi.fn(async () => []);
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: "conv-1",
                mode: "AI_ACTIVE",
                autoReplyBlocked: false,
                assignedToId: null,
                awaitingField: null,
                needsHuman: false,
                needsHumanReason: null,
              },
            ],
            orderBy: () => ({
              limit: async () => [],
            }),
          }),
        }),
      }),
      insert: () => ({
        values: insertValues,
      }),
      update: () => ({
        set: () => ({
          where: async () => [],
        }),
      }),
    };

    const result = await processInboundForAI(db as never, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: null,
      inboundText: "Hola",
      messageType: "text",
    });

    // Message persistence is the WhatsApp inbound handler; assistant must not reply.
    expect(result.replied).toBe(false);
    expect(shouldAutoSendWhatsApp("OFF", false)).toBe(false);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantSkipped: true,
        metadata: expect.objectContaining({
          aiMode: "OFF",
          failClosed: true,
        }),
      })
    );
  });

  it("OFF + pedido de cotización ⇒ persiste estado pero no autoenvía", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "OFF",
    });

    const updates: unknown[] = [];
    const inserts: unknown[] = [];
    let selectN = 0;
    const db = {
      select: () => {
        selectN += 1;
        return {
          from: () => ({
            where: () => ({
              limit: async () => {
                if (selectN === 1) {
                  return [
                    {
                      id: "conv-1",
                      mode: "AI_ACTIVE",
                      autoReplyBlocked: false,
                      assignedToId: null,
                      awaitingField: null,
                      needsHuman: false,
                      needsHumanReason: null,
                    },
                  ];
                }
                return [];
              },
              orderBy: () => ({
                limit: async () => [],
              }),
            }),
          }),
        };
      },
      insert: () => ({
        values: (v: unknown) => {
          inserts.push(v);
          return {
            returning: async () => [{ id: "sum-1" }],
            then: (resolve: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(resolve),
          };
        },
      }),
      update: () => ({
        set: (v: unknown) => {
          updates.push(v);
          return { where: async () => [] };
        },
      }),
    };

    const result = await processInboundForAI(db as never, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: null,
      inboundText: "Hola, quiero cotizar una prepaga para mi familia",
      messageType: "text",
    });

    expect(result.replied).toBe(false);
    expect(shouldAutoSendWhatsApp("OFF", false)).toBe(false);
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ awaitingField: expect.any(String) }),
      ])
    );
  });
});
