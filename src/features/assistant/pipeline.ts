/**
 * Closed-scope Assistant pipeline.
 * Guards run before any generative provider call.
 */

import { resolveDeterministicReply } from "./deterministic-replies";
import { inspectMessageType } from "./message-type-guard";
import { decideAssistantPolicy } from "./policy-engine";
import {
  classifyScopeHeuristic,
  replyLooksLikeLeak,
} from "./scope-classifier";
import type {
  AssistantPipelineResult,
  IAssistantProvider,
  InboundAssistantMessage,
  ScopeClassification,
} from "./types";

export type RunAssistantPipelineInput = {
  message: InboundAssistantMessage;
  provider: IAssistantProvider;
  priorOutOfScopeCount?: number;
  assignedToHuman?: boolean;
  insideBusinessHours?: boolean;
};

export async function runAssistantPipeline(
  input: RunAssistantPipelineInput
): Promise<AssistantPipelineResult> {
  const guard = inspectMessageType(input.message);

  let classification: ScopeClassification | null = null;
  if (guard.supportedForLlm) {
    classification = classifyScopeHeuristic(guard.text);
  }

  const decision = await decideAssistantPolicy({
    guard,
    classification,
    priorOutOfScopeCount: input.priorOutOfScopeCount,
    assignedToHuman: input.assignedToHuman,
    insideBusinessHours: input.insideBusinessHours,
  });

  const base = {
    needsHuman: decision.needsHuman,
    assistantSkipped: decision.assistantSkipped,
    skipReason: decision.skipReason,
    createTask: decision.createTask,
    classification: decision.classification,
    calledResponseGenerator: false,
    audit: {
      ...decision.audit,
      action: decision.action,
      assistantSkipped: decision.assistantSkipped,
      skipReason: decision.skipReason,
    },
  };

  if (decision.action === "SKIP_SILENT") {
    return { ...base, replied: false, replyText: null };
  }

  if (decision.action === "DETERMINISTIC_REPLY") {
    const key = decision.deterministicReplyKey ?? "handoffGeneric";
    const replyText = resolveDeterministicReply(key);
    return {
      ...base,
      replied: true,
      replyText,
      calledResponseGenerator: false,
    };
  }

  // GENERATE — text only, already policy-approved
  if (!guard.supportedForLlm) {
    // Should be unreachable if policy is correct
    return {
      ...base,
      replied: false,
      replyText: null,
      assistantSkipped: true,
      skipReason: "UNSUPPORTED_MEDIA",
      calledResponseGenerator: false,
      needsHuman: true,
    };
  }

  if (decision.blockResponseGenerator) {
    return {
      ...base,
      replied: false,
      replyText: null,
      assistantSkipped: true,
      skipReason: decision.skipReason ?? "DETERMINISTIC_FLOW",
    };
  }

  const { content } = await input.provider.generate({
    text: guard.text,
    classification: decision.classification,
  });

  let replyText = content.trim();
  let needsHuman = decision.needsHuman;
  if (replyLooksLikeLeak(replyText)) {
    replyText = resolveDeterministicReply("promptInjection");
    needsHuman = true;
  }

  return {
    ...base,
    replied: true,
    replyText,
    needsHuman,
    assistantSkipped: false,
    calledResponseGenerator: true,
    audit: { ...base.audit, generated: true },
  };
}
