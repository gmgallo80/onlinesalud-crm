/**
 * Shared quote qualification advance — pure (no DB / no WhatsApp).
 * Used by simulator session state and processInboundForAI.
 */

import {
  mergeExtractionByConfidence,
  type CommercialExtraction,
  type CrmFieldConfidenceMap,
} from "./extraction";
import { planQuoteQualificationStep } from "./qualification";
import { extractQualificationHints } from "./qualification-extract";
import type { AssistantIntent } from "./types";
import { isQuoteFamilyIntent } from "./scope-classifier";

export type QualificationAdvanceResult = {
  merged: Partial<CommercialExtraction>;
  confidence: CrmFieldConfidenceMap;
  awaitingField: string | null;
  replyText: string;
  needsHuman: boolean;
  reason: string;
  intent: AssistantIntent;
  applied: boolean;
};

export function advanceQuoteQualification(input: {
  intent: AssistantIntent;
  inboundText: string;
  awaitingField: string | null;
  existing: Partial<CommercialExtraction>;
  existingConfidence: CrmFieldConfidenceMap;
  isExactPrice?: boolean;
}): QualificationAdvanceResult | null {
  const intent = input.intent;
  if (!isQuoteFamilyIntent(intent) && !input.awaitingField) return null;

  // FOLLOW_UP / UNKNOWN during slot-fill stays a quote.
  const planIntent: AssistantIntent = isQuoteFamilyIntent(intent) ? intent : "QUOTE";

  const hints = extractQualificationHints(input.inboundText, input.awaitingField);
  const { merged, confidence } = mergeExtractionByConfidence(
    input.existing,
    input.existingConfidence,
    hints
  );

  const step = planQuoteQualificationStep({
    intent: planIntent,
    extraction: merged,
    isExactPrice: input.isExactPrice === true || intent === "QUOTE_EXACT_PRICE",
    isFollowUp: Boolean(input.awaitingField),
  });
  if (!step) return null;

  return {
    merged,
    confidence,
    awaitingField: step.awaitingField,
    replyText: step.replyText,
    needsHuman: step.needsHuman,
    reason: step.reason,
    intent: planIntent,
    applied: true,
  };
}
