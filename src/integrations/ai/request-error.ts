/** Safe diagnostics only. Never carry response bodies, prompts or API keys. */
export type AIRequestErrorCode = "AUTH" | "PERMISSION" | "QUOTA" | "RATE_LIMIT" | "MODEL_NOT_FOUND" | "BAD_REQUEST" | "UPSTREAM" | "NETWORK" | "TIMEOUT" | "TRUNCATED" | "EMPTY" | "REFUSAL";

export class AIRequestError extends Error {
  constructor(readonly code: AIRequestErrorCode, readonly httpStatus?: number) {
    super(`OpenAI ${code}${httpStatus ? ` (HTTP ${httpStatus})` : ""}`);
    this.name = "AIRequestError";
  }
}
