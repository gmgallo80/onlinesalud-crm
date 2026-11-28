/**
 * AI Provider abstraction — never couple business logic to a single LLM vendor.
 */

export type AIMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type AIChatRequest = {
  messages: AIMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: {
    type: "json_schema";
    json_schema: { name: string; strict: true; schema: Record<string, unknown> };
  };
};

export type AIChatResponse = {
  content: string;
  model: string;
  provider: string;
  usage?: { promptTokens?: number; completionTokens?: number };
};

/** Structured data an AI provider may extract from a sales conversation. Never health data. */
export type ExtractedLeadInfo = {
  firstName?: string;
  lastName?: string;
  /** Ages of the people to cover. */
  ages?: number[];
  incomeType?: import("@/types").IncomeType;
  zone?: string;
  providerInterest?: string;
  timeline?: string;
  urgencyNotes?: string;
  confidence: number;
};

export interface AIProvider {
  readonly name: string;
  chat(request: AIChatRequest): Promise<AIChatResponse>;
  extractStructured?(
    conversationText: string
  ): Promise<ExtractedLeadInfo>;
  summarize?(conversationText: string): Promise<string>;
}
