import type {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  ExtractedLeadInfo,
} from "./types";
import { AIRequestError } from "./request-error";

/**
 * OpenAI adapter. Fail closed on errors — no silent mock fallback.
 */
export class OpenAIProvider implements AIProvider {
  readonly name = "openai";

  constructor(
    private apiKey: string,
    private model: string
  ) {}

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    let res: Response;
    try {
      res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(45000),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        messages: request.messages,
        ...(/^(gpt-5|o[1-9])/.test(this.model) ? {} : { temperature: request.temperature ?? 0.4 }),
        max_completion_tokens: request.maxTokens ?? 2048,
        store: false,
        ...(request.responseFormat ? { response_format: request.responseFormat } : {}),
      }),
      });
    } catch (error) {
      throw new AIRequestError(error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "TIMEOUT" : "NETWORK");
    }

    if (!res.ok) {
      // Inspect only to classify known codes; never retain/return provider text.
      const body = await res.json().catch(() => null) as { error?: { code?: unknown } } | null;
      const code = body?.error?.code;
      throw new AIRequestError(
        code === "insufficient_quota" ? "QUOTA" :
        res.status === 401 ? "AUTH" :
        res.status === 403 ? "PERMISSION" :
        res.status === 429 ? "RATE_LIMIT" :
        res.status === 404 ? "MODEL_NOT_FOUND" :
        res.status === 400 ? "BAD_REQUEST" : "UPSTREAM", res.status
      );
    }

    const data = (await res.json()) as {
      choices: { message: { content: string; refusal?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const content = data.choices?.[0]?.message?.content;
    if (data.choices?.[0]?.message?.refusal || data.choices?.[0]?.finish_reason === "content_filter") throw new AIRequestError("REFUSAL");
    if (data.choices?.[0]?.finish_reason === "length") throw new AIRequestError("TRUNCATED");
    if (typeof content !== "string" || !content.trim()) throw new AIRequestError("EMPTY");
    return {
      content,
      model: this.model,
      provider: "openai",
      usage: {
        promptTokens: data.usage?.prompt_tokens,
        completionTokens: data.usage?.completion_tokens,
      },
    };
  }

  async extractStructured(conversationText: string): Promise<ExtractedLeadInfo> {
    // No silent mock fallback — caller must handle unavailability.
    void conversationText;
    throw new Error("OpenAI extractStructured not implemented without live structured API");
  }

  async summarize(conversationText: string): Promise<string> {
    const res = await this.chat({
      messages: [
        {
          role: "system",
          content:
            "Resumí en 2-3 oraciones en español una conversación de venta de medicina prepaga: quiénes se quieren cubrir (edades), tipo de ingreso, zona y prepaga de interés. No incluyas datos de salud. No inventes precios ni condiciones.",
        },
        { role: "user", content: conversationText },
      ],
      temperature: 0.2,
    });
    return res.content;
  }
}
