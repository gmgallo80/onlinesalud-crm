/**
 * Structured quote-qualification extraction + confidence-gated merge.
 * Never contains health data: the assistant does not collect it.
 */

import type { IncomeType } from "@/types";

export type CommercialExtraction = {
  /** Ages of every person to be covered (titular first when known). */
  ages?: number[] | null;
  groupSize?: number | null;
  incomeType?: IncomeType | null;
  zone?: string | null;
  /** Provider name the client prefers, or "Sin preferencia". */
  providerInterest?: string | null;
  timeframe?: string | null;
  confidence: number;
  sourceMessageId?: string | null;
};

export const EXTRACTION_FIELDS = [
  "ages",
  "groupSize",
  "incomeType",
  "zone",
  "providerInterest",
  "timeframe",
] as const;

export type ExtractionField = (typeof EXTRACTION_FIELDS)[number];

export type CrmFieldConfidenceMap = Partial<Record<ExtractionField, number>>;

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Never overwrite a value that has higher stored confidence with a
 * lower-confidence extraction.
 */
export function mergeExtractionByConfidence(
  existing: Partial<CommercialExtraction>,
  existingConfidence: CrmFieldConfidenceMap,
  incoming: CommercialExtraction
): {
  merged: Partial<CommercialExtraction>;
  confidence: CrmFieldConfidenceMap;
  changedFields: string[];
} {
  const merged: Partial<CommercialExtraction> = { ...existing };
  const confidence: CrmFieldConfidenceMap = { ...existingConfidence };
  const changedFields: string[] = [];

  for (const field of EXTRACTION_FIELDS) {
    const nextVal = incoming[field];
    if (nextVal === undefined || nextVal === null || nextVal === "") continue;
    if (Array.isArray(nextVal) && nextVal.length === 0) continue;

    const prevConf = confidence[field] ?? 0;
    if (incoming.confidence < prevConf) continue;

    if (!same(existing[field], nextVal)) {
      (merged as Record<string, unknown>)[field] = nextVal;
      confidence[field] = incoming.confidence;
      changedFields.push(field);
    } else if (prevConf < incoming.confidence) {
      confidence[field] = incoming.confidence;
    }
  }

  return { merged, confidence, changedFields };
}
