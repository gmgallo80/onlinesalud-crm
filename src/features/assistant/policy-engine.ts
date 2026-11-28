/**
 * Policy Engine — decide GENERATE / DETERMINISTIC / HANDOFF / SKIP.
 * Difficult queries → handoff, never model escalation.
 */

import type { MessageTypeGuardResult } from "./message-type-guard";
import type { DeterministicReplyCatalog } from "./deterministic-replies";
import type {
  AssistantIntent,
  AssistantPolicyDecision,
  ScopeClassification,
} from "./types";

const HANDOFF_REPLY: Partial<Record<AssistantIntent, keyof DeterministicReplyCatalog>> = {
  HUMAN_REQUEST: "handoffGeneric",
  SENSITIVE_HEALTH: "handoffHealth",
  SENSITIVE_LEGAL: "handoffGeneric",
  SENSITIVE_NEGOTIATION: "handoffGeneric",
  EXISTING_CLIENT: "handoffExistingClient",
};

export type PolicyContext = {
  guard: MessageTypeGuardResult;
  classification: ScopeClassification | null;
  /** Consecutive prior OUT_OF_SCOPE auto-replies in this conversation. */
  priorOutOfScopeCount?: number;
  /** Conversation already assigned to a human agent. */
  assignedToHuman?: boolean;
  /** Inside configured business hours. */
  insideBusinessHours?: boolean;
  /** Max OOS auto-replies before silent skip (default 2). */
  maxOutOfScopeReplies?: number;
};

export async function decideAssistantPolicy(
  ctx: PolicyContext
): Promise<AssistantPolicyDecision> {
  const maxOos = ctx.maxOutOfScopeReplies ?? 2;

  // Assigned + business hours: avoid unnecessary auto-replies (existing human attention rules).
  if (ctx.assignedToHuman && ctx.insideBusinessHours) {
    const classification: ScopeClassification = ctx.classification ?? {
      scope: "UNCERTAIN",
      intent: "UNKNOWN",
      confidence: 0,
    };
    return {
      action: "SKIP_SILENT",
      needsHuman: true,
      assistantSkipped: true,
      skipReason: "HUMAN_REQUIRED",
      createTask: false,
      blockResponseGenerator: true,
      blockClassificationLlm: true,
      classification,
      audit: { reason: "assigned_inside_hours" },
    };
  }

  if (!ctx.guard.supportedForLlm) {
    const classification: ScopeClassification = {
      scope: "UNCERTAIN",
      intent: "UNKNOWN",
      confidence: 1,
    };
    return {
      action:
        ctx.guard.skipReason === "EMPTY_MESSAGE"
          ? "DETERMINISTIC_REPLY"
          : "DETERMINISTIC_REPLY",
      needsHuman: ctx.guard.needsHuman,
      assistantSkipped: true,
      skipReason: ctx.guard.skipReason,
      deterministicReplyKey: ctx.guard.deterministicReplyKey,
      createTask: ctx.guard.createTask,
      blockResponseGenerator: true,
      blockClassificationLlm: true,
      classification,
      audit: {
        messageType: ctx.guard.type,
        media: ctx.guard.auditMetadata,
      },
    };
  }

  const classification = ctx.classification!;
  const priorOos = ctx.priorOutOfScopeCount ?? 0;

  if (classification.intent === "PROMPT_INJECTION") {
    return {
      action: "DETERMINISTIC_REPLY",
      needsHuman: false,
      assistantSkipped: true,
      skipReason: "OUT_OF_SCOPE",
      deterministicReplyKey: "promptInjection",
      createTask: false,
      blockResponseGenerator: true,
      blockClassificationLlm: true,
      classification,
      audit: { injectionAttempt: true },
    };
  }

  if (classification.scope === "OUT_OF_SCOPE") {
    if (priorOos >= maxOos) {
      return {
        action: "SKIP_SILENT",
        needsHuman: false,
        assistantSkipped: true,
        skipReason: "REPEATED_OUT_OF_SCOPE",
        createTask: false,
        blockResponseGenerator: true,
        blockClassificationLlm: true,
        classification,
        audit: { priorOutOfScopeCount: priorOos },
      };
    }
    return {
      action: "DETERMINISTIC_REPLY",
      needsHuman: false,
      assistantSkipped: true,
      skipReason: "OUT_OF_SCOPE",
      deterministicReplyKey: "outOfScope",
      createTask: false,
      blockResponseGenerator: true,
      blockClassificationLlm: true,
      classification,
      audit: { priorOutOfScopeCount: priorOos },
    };
  }

  const handoffKey = HANDOFF_REPLY[classification.intent];
  if (handoffKey) {
    return {
      action: "DETERMINISTIC_REPLY",
      needsHuman: true,
      assistantSkipped: true,
      skipReason: "HUMAN_REQUIRED",
      deterministicReplyKey: handoffKey,
      createTask: true,
      blockResponseGenerator: true,
      blockClassificationLlm: true,
      classification,
      audit: { handoffIntent: classification.intent },
    };
  }

  // QUOTE / QUOTE_EXACT_PRICE → continue (GENERATE). Qualification may
  // replace the reply downstream; prices are never invented.

  if (
    classification.scope === "UNCERTAIN" &&
    classification.confidence < 0.55
  ) {
    return {
      action: "DETERMINISTIC_REPLY",
      needsHuman: true,
      assistantSkipped: true,
      skipReason: "HUMAN_REQUIRED",
      deterministicReplyKey: "handoffGeneric",
      createTask: true,
      blockResponseGenerator: true,
      blockClassificationLlm: false,
      classification,
      audit: { uncertainLowConfidence: true },
    };
  }

  return {
    action: "GENERATE",
    needsHuman: false,
    assistantSkipped: false,
    createTask: false,
    blockResponseGenerator: false,
    blockClassificationLlm: false,
    classification,
    audit: {},
  };
}
