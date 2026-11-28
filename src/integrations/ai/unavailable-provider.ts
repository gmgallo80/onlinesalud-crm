/**
 * Fail-closed provider — never generates content.
 * Used when no real provider is configured / allowed.
 */

import type {
  AIChatRequest,
  AIChatResponse,
  AIProvider,
  ExtractedLeadInfo,
} from "./types";

export class AIProviderUnavailableError extends Error {
  readonly code = "AI_PROVIDER_UNAVAILABLE";
  constructor(public readonly reason: string) {
    super(`AI provider unavailable: ${reason}`);
    this.name = "AIProviderUnavailableError";
  }
}

export class UnavailableAIProvider implements AIProvider {
  readonly name: string;

  constructor(private readonly reason: string) {
    this.name = `unavailable:${reason}`;
  }

  get unavailableReason(): string {
    return this.reason;
  }

  async chat(_request: AIChatRequest): Promise<AIChatResponse> {
    void _request;
    throw new AIProviderUnavailableError(this.reason);
  }

  async extractStructured(
    _conversationText: string
  ): Promise<ExtractedLeadInfo> {
    void _conversationText;
    throw new AIProviderUnavailableError(this.reason);
  }

  async summarize(_conversationText: string): Promise<string> {
    void _conversationText;
    throw new AIProviderUnavailableError(this.reason);
  }
}

export function isAIProviderAvailable(provider: AIProvider): boolean {
  return !(provider instanceof UnavailableAIProvider);
}

export function assertAIProviderAvailable(provider: AIProvider): void {
  if (!isAIProviderAvailable(provider)) {
    const reason =
      provider instanceof UnavailableAIProvider
        ? provider.unavailableReason
        : provider.name;
    throw new AIProviderUnavailableError(reason);
  }
}
