import { env } from "@/lib/env";
import type { AIProvider } from "./types";
import { MockAIProvider } from "./mock-provider";
import { OpenAIProvider } from "./openai-provider";
import { UnavailableAIProvider } from "./unavailable-provider";

export type {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  AIMessage,
  ExtractedLeadInfo,
} from "./types";
export {
  UnavailableAIProvider,
  isAIProviderAvailable,
  assertAIProviderAvailable,
  AIProviderUnavailableError,
} from "./unavailable-provider";
export { MockAIProvider } from "./mock-provider";

let cached: AIProvider | null = null;

/**
 * Mock is allowed only in development/test, or when explicitly enabled in production.
 * Never silently fall back to mock when a live provider is missing.
 */
export function isMockAIProviderAllowed(): boolean {
  if (env.NODE_ENV === "production") {
    return Boolean(env.AI_ALLOW_MOCK_IN_PRODUCTION);
  }
  // development + test
  return true;
}

export type AIProviderResolution = {
  provider: AIProvider;
  available: boolean;
  reason: string;
};

/**
 * Resolve which provider would be used — fail closed, no silent mock fallback.
 */
export function resolveAIProvider(): AIProviderResolution {
  const mode = env.AI_PROVIDER;

  if (mode === "openai") {
    if (env.OPENAI_API_KEY) {
      return {
        provider: new OpenAIProvider(env.OPENAI_API_KEY, env.AI_MODEL),
        available: true,
        reason: "openai_configured",
      };
    }
    return {
      provider: new UnavailableAIProvider("openai_missing_api_key"),
      available: false,
      reason: "openai_missing_api_key",
    };
  }

  if (mode === "gemini") {
    // Not wired yet — never pretend with mock
    return {
      provider: new UnavailableAIProvider("gemini_not_implemented"),
      available: false,
      reason: "gemini_not_implemented",
    };
  }

  if (mode === "mock") {
    if (isMockAIProviderAllowed()) {
      return {
        provider: new MockAIProvider(),
        available: true,
        reason: "mock_allowed",
      };
    }
    return {
      provider: new UnavailableAIProvider("mock_disabled_in_production"),
      available: false,
      reason: "mock_disabled_in_production",
    };
  }

  return {
    provider: new UnavailableAIProvider(`unknown_provider:${String(mode)}`),
    available: false,
    reason: `unknown_provider:${String(mode)}`,
  };
}

export function getAIProvider(): AIProvider {
  if (cached) return cached;
  const resolved = resolveAIProvider();
  cached = resolved.provider;
  return cached;
}

export function resetAIProviderCache() {
  cached = null;
}
