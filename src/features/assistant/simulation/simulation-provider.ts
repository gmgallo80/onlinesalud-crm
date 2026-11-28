/**
 * Simulation-only AI provider — isolated MockAIProvider instance.
 * Does NOT call getAIProvider() / resolveAIProvider().
 * Does NOT require AI_ALLOW_MOCK_IN_PRODUCTION.
 */

import { MockAIProvider } from "@/integrations/ai/mock-provider";
import type { AIProvider } from "@/integrations/ai/types";
import { TextOnlyAssistantProvider } from "@/features/assistant/provider";
import type { IAssistantProvider } from "@/features/assistant/types";
import { AI_SYSTEM_PROMPT } from "@/integrations/ai/system-prompt";

export function createSimulationMockProvider(): AIProvider {
  return new MockAIProvider();
}

/**
 * IAssistantProvider that chats via an explicit AIProvider (simulation mock).
 * Optional KB context is appended to the system prompt — never invents KB.
 */
export function createSimulationAssistantProvider(options: {
  ai: AIProvider;
  kbContext?: string | null;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): IAssistantProvider {
  const { ai, kbContext, history = [] } = options;
  return new TextOnlyAssistantProvider(async ({ text }) => {
    const systemParts = [
      AI_SYSTEM_PROMPT,
      "",
      "MODO: SIMULACIÓN SEGURA — no enviás mensajes reales.",
      "Proveedor de prueba — no representa la calidad de un modelo de IA real.",
    ];
    if (kbContext && kbContext.trim()) {
      systemParts.push("", "Contexto de Knowledge Base (ACTIVE):", kbContext);
    } else {
      systemParts.push(
        "",
        "No hay documentos ACTIVE recuperados de la Knowledge Base para esta consulta."
      );
    }

    const result = await ai.chat({
      messages: [
        { role: "system", content: systemParts.join("\n") },
        ...history.map((h) => ({
          role: h.role as "user" | "assistant",
          content: h.content,
        })),
        { role: "user", content: text },
      ],
      temperature: 0.4,
      maxTokens: 400,
    });
    return { content: result.content };
  });
}
