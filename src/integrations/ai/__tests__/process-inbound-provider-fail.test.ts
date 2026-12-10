import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ASSISTANT_ORG_SETTINGS } from "@/features/assistant";
import * as settingsStore from "@/features/assistant/settings-store";
import {
  AIProviderUnavailableError,
  UnavailableAIProvider,
} from "@/integrations/ai";

vi.mock("@/integrations/ai", async () => {
  const actual = await vi.importActual<typeof import("@/integrations/ai")>(
    "@/integrations/ai"
  );
  const unavailable = new actual.UnavailableAIProvider("openai_missing_api_key");
  return {
    ...actual,
    resolveAIProvider: () => ({
      provider: unavailable,
      available: false,
      reason: "openai_missing_api_key",
    }),
    getAIProvider: () => unavailable,
  };
});

import { processInboundForAI } from "@/services/ai-assistant";

function thenableResult<T>(value: T) {
  const chain = {
    limit: async () => value,
    orderBy: () => chain,
    then: (resolve: (v: T) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

describe("processInboundForAI provider fail-closed", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("unavailable provider ⇒ FAILED run + handoff + no reply", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "SUGGESTIONS",
    });

    const capturedInserts: unknown[] = [];
    const updateSet = vi.fn();
    let selectCalls = 0;

    const db = {
      select: () => {
        selectCalls += 1;
        if (selectCalls === 1) {
          return {
            from: () => ({
              where: () =>
                thenableResult([
                  {
                    id: "conv-1",
                    mode: "AI_ACTIVE",
                    autoReplyBlocked: false,
                    assignedToId: null,
                    awaitingField: null,
                  },
                ]),
            }),
          };
        }
        if (selectCalls === 2) {
          return {
            from: () => ({
              where: () => thenableResult([]),
            }),
          };
        }
        if (selectCalls === 3) {
          return {
            from: () => ({
              where: () =>
                thenableResult([
                  {
                    key: "ai",
                    value: { enabled: true },
                  },
                ]),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [],
              }),
              then: (resolve: (v: unknown) => unknown) =>
                Promise.resolve([]).then(resolve),
            }),
          }),
        };
      },
      insert: () => ({
        values: (vals: unknown) => {
          capturedInserts.push(vals);
          return {
            returning: async () => [{ id: "act-1" }],
            then: (resolve: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(resolve),
          };
        },
      }),
      update: () => ({
        set: (vals: unknown) => {
          updateSet(vals);
          return {
            where: async () => [],
          };
        },
      }),
    };

    const result = await processInboundForAI(db as never, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: null,
      inboundText: "¿Cuál es el horario de atención de Opciones de Salud?",
      messageType: "text",
    });

    expect(result.replied).toBe(false);
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        needsHuman: true,
        autoReplyBlocked: true,
      })
    );
    expect(capturedInserts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: "FAILED",
          skipReason: "HUMAN_REQUIRED",
          policyAction: "HANDOFF",
          metadata: expect.objectContaining({
            failClosed: true,
            providerReason: "openai_missing_api_key",
          }),
        }),
      ])
    );
  });

  it("UnavailableAIProvider error code is stable", () => {
    const err = new AIProviderUnavailableError("openai_missing_api_key");
    expect(err.code).toBe("AI_PROVIDER_UNAVAILABLE");
    expect(new UnavailableAIProvider("x")).toBeInstanceOf(UnavailableAIProvider);
  });
});
