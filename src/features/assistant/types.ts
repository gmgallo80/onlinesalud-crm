/**
 * Closed-scope Assistant — shared types.
 * See docs/ASSISTANT.md
 */

export type AssistantMessageType =
  | "text"
  | "image"
  | "document"
  | "audio"
  | "video"
  | "sticker"
  | "location"
  | "contacts"
  | "interactive"
  | "button"
  | "reaction"
  | "unsupported"
  | "unknown";

export type AssistantScope = "IN_SCOPE" | "OUT_OF_SCOPE" | "UNCERTAIN";

export type AssistantIntent =
  /** Wants a quote / plan options → multi-turn qualification. */
  | "QUOTE"
  /** Demands an exact price now → still qualify; never invent a price. */
  | "QUOTE_EXACT_PRICE"
  /** Questions about plans, providers, aportes, requisitos (KB). */
  | "PLAN_INFO"
  | "FAQ_INSTITUTIONAL"
  | "COVERAGE"
  | "CONTACT"
  | "FOLLOW_UP"
  | "HUMAN_REQUEST"
  /** Health details (preexistencias, embarazo, tratamientos): human only. */
  | "SENSITIVE_HEALTH"
  | "SENSITIVE_LEGAL"
  | "SENSITIVE_NEGOTIATION"
  /** Already a client: credencial, factura, reintegro, baja… → human. */
  | "EXISTING_CLIENT"
  | "PROMPT_INJECTION"
  | "OUT_OF_SCOPE_GENERAL"
  | "UNKNOWN";

export type AssistantSkipReason =
  | "UNSUPPORTED_IMAGE"
  | "UNSUPPORTED_AUDIO"
  | "UNSUPPORTED_DOCUMENT"
  | "UNSUPPORTED_VIDEO"
  | "UNSUPPORTED_STICKER"
  | "UNSUPPORTED_LOCATION"
  | "UNSUPPORTED_CONTACTS"
  | "UNSUPPORTED_MEDIA"
  | "OUT_OF_SCOPE"
  | "HUMAN_REQUIRED"
  | "DETERMINISTIC_FLOW"
  | "EMPTY_MESSAGE"
  | "REPEATED_OUT_OF_SCOPE";

export type ScopeClassification = {
  scope: AssistantScope;
  intent: AssistantIntent;
  confidence: number;
};

export type InboundAssistantMessage = {
  type: AssistantMessageType;
  text?: string | null;
  /** Opaque media id for audit only — never sent to LLM. */
  mediaId?: string | null;
};

export type AssistantPolicyAction =
  | "GENERATE"
  | "DETERMINISTIC_REPLY"
  | "HANDOFF"
  | "SKIP_SILENT";

export type AssistantPolicyDecision = {
  action: AssistantPolicyAction;
  needsHuman: boolean;
  assistantSkipped: boolean;
  skipReason?: AssistantSkipReason;
  deterministicReplyKey?: keyof import("./deterministic-replies").DeterministicReplyCatalog;
  createTask: boolean;
  /** True when response generation LLM must not be called. */
  blockResponseGenerator: boolean;
  /** True when classification LLM must not be called (heuristic already decided). */
  blockClassificationLlm: boolean;
  classification: ScopeClassification;
  audit: Record<string, unknown>;
};

/** Only text payloads may reach the generative provider. */
export type AssistantGenerationRequest = {
  text: string;
  classification: ScopeClassification;
};

export interface IAssistantProvider {
  /**
   * Response generation — TEXT only, already in-scope per policy.
   * Implementations must reject non-text (defensive).
   */
  generate(request: AssistantGenerationRequest): Promise<{ content: string }>;
}

export type AssistantPipelineResult = {
  replied: boolean;
  replyText: string | null;
  needsHuman: boolean;
  assistantSkipped: boolean;
  skipReason?: AssistantSkipReason;
  createTask: boolean;
  classification: ScopeClassification;
  /** Whether IAssistantProvider.generate was invoked. */
  calledResponseGenerator: boolean;
  audit: Record<string, unknown>;
};
