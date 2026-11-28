import { beforeEach, describe, expect, it, vi } from "vitest";

const envState = vi.hoisted(() => ({
  NODE_ENV: "test" as string,
  AI_PROVIDER: "mock" as "mock" | "openai" | "gemini",
  AI_ALLOW_MOCK_IN_PRODUCTION: false as boolean | undefined,
  OPENAI_API_KEY: undefined as string | undefined,
  AI_MODEL: "gpt-5-nano",
}));

vi.mock("@/lib/env", () => ({
  env: envState,
}));

import {
  getAIProvider,
  resetAIProviderCache,
  resolveAIProvider,
  isMockAIProviderAllowed,
  UnavailableAIProvider,
  AIProviderUnavailableError,
  assertAIProviderAvailable,
  isAIProviderAvailable,
  MockAIProvider,
} from "@/integrations/ai";

describe("AI provider fail-closed resolution", () => {
  beforeEach(() => {
    resetAIProviderCache();
    envState.NODE_ENV = "test";
    envState.AI_PROVIDER = "mock";
    envState.AI_ALLOW_MOCK_IN_PRODUCTION = false;
    envState.OPENAI_API_KEY = undefined;
  });

  it("allows MockAIProvider in development/test", () => {
    envState.NODE_ENV = "development";
    expect(isMockAIProviderAllowed()).toBe(true);
    const r = resolveAIProvider();
    expect(r.available).toBe(true);
    expect(r.provider).toBeInstanceOf(MockAIProvider);
    expect(r.reason).toBe("mock_allowed");
  });

  it("blocks MockAIProvider in production without explicit allow", () => {
    envState.NODE_ENV = "production";
    envState.AI_PROVIDER = "mock";
    envState.AI_ALLOW_MOCK_IN_PRODUCTION = false;
    expect(isMockAIProviderAllowed()).toBe(false);
    const r = resolveAIProvider();
    expect(r.available).toBe(false);
    expect(r.provider).toBeInstanceOf(UnavailableAIProvider);
    expect(r.reason).toBe("mock_disabled_in_production");
  });

  it("allows MockAIProvider in production only with AI_ALLOW_MOCK_IN_PRODUCTION", () => {
    envState.NODE_ENV = "production";
    envState.AI_PROVIDER = "mock";
    envState.AI_ALLOW_MOCK_IN_PRODUCTION = true;
    const r = resolveAIProvider();
    expect(r.available).toBe(true);
    expect(r.provider).toBeInstanceOf(MockAIProvider);
  });

  it("openai without API key → UnavailableAIProvider (no mock fallback)", () => {
    envState.NODE_ENV = "production";
    envState.AI_PROVIDER = "openai";
    envState.OPENAI_API_KEY = undefined;
    const r = resolveAIProvider();
    expect(r.available).toBe(false);
    expect(r.provider).toBeInstanceOf(UnavailableAIProvider);
    expect(r.reason).toBe("openai_missing_api_key");
  });

  it("openai with API key → OpenAI provider", () => {
    envState.AI_PROVIDER = "openai";
    envState.OPENAI_API_KEY = "sk-test";
    const r = resolveAIProvider();
    expect(r.available).toBe(true);
    expect(r.provider.name).toBe("openai");
  });

  it("gemini → UnavailableAIProvider (not implemented, no mock)", () => {
    envState.AI_PROVIDER = "gemini";
    const r = resolveAIProvider();
    expect(r.available).toBe(false);
    expect(r.reason).toBe("gemini_not_implemented");
  });

  it("getAIProvider returns UnavailableAIProvider when mock blocked in production", () => {
    envState.NODE_ENV = "production";
    envState.AI_PROVIDER = "mock";
    const p = getAIProvider();
    expect(p).toBeInstanceOf(UnavailableAIProvider);
    expect(isAIProviderAvailable(p)).toBe(false);
  });

  it("UnavailableAIProvider.chat throws AIProviderUnavailableError", async () => {
    const p = new UnavailableAIProvider("test_reason");
    await expect(
      p.chat({ messages: [{ role: "user", content: "hola" }] })
    ).rejects.toBeInstanceOf(AIProviderUnavailableError);
  });

  it("assertAIProviderAvailable throws for unavailable", () => {
    expect(() =>
      assertAIProviderAvailable(new UnavailableAIProvider("x"))
    ).toThrow(AIProviderUnavailableError);
  });
});
