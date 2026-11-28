/**
 * IAssistantProvider — TEXT-only generation surface.
 * Adapters must never accept media / URLs / media IDs for LLM.
 */

import {
  assertAIProviderAvailable,
  getAIProvider,
} from "@/integrations/ai";
import { AI_SYSTEM_PROMPT } from "@/integrations/ai/system-prompt";
import { resolveAssistantModel } from "./models";
import type { AssistantGenerationRequest, IAssistantProvider } from "./types";

export class TextOnlyAssistantProvider implements IAssistantProvider {
  constructor(private readonly generateFn?: IAssistantProvider["generate"]) {}

  async generate(request: AssistantGenerationRequest): Promise<{ content: string }> {
    if (typeof request.text !== "string" || !request.text.trim()) {
      throw new Error("IAssistantProvider only accepts non-empty text");
    }
    // Defensive: reject payloads that smuggle media
    const forbidden = request as unknown as Record<string, unknown>;
    if (
      forbidden.imageUrl ||
      forbidden.mediaId ||
      forbidden.audioUrl ||
      forbidden.documentUrl ||
      forbidden.vision
    ) {
      throw new Error("IAssistantProvider rejects media payloads");
    }

    if (this.generateFn) {
      return this.generateFn(request);
    }

    const model = resolveAssistantModel("generation");
    const provider = getAIProvider();
    assertAIProviderAvailable(provider);
    const result = await provider.chat({
      messages: [
        { role: "system", content: AI_SYSTEM_PROMPT },
        { role: "user", content: request.text },
      ],
      temperature: 0.4,
      maxTokens: 400,
    });
    // Model id is resolved for audit/policy; chat adapter uses env default.
    void model;
    return { content: result.content };
  }
}

export function createTrackingAssistantProvider(
  onGenerate: (req: AssistantGenerationRequest) => void
): IAssistantProvider {
  return {
    async generate(request) {
      onGenerate(request);
      return { content: "Respuesta de prueba in-scope." };
    },
  };
}
