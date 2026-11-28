import type { IncomeType, ScoreBand, Timeline } from "@/types";

/**
 * Inputs that make a health-plan opportunity more likely to close. Only data
 * the client gave us; health notes (preexistencias) never take part.
 */
export interface LeadScoreInput {
  timeline?: Timeline | null;
  /** Number of people with a known age in the family group. */
  familyMembersWithAge?: number;
  incomeType?: IncomeType | null;
  zone?: string | null;
  hasInterestedProvider?: boolean;
  hasEmail?: boolean;
  whatsappResponded?: boolean;
  docsAvailable?: boolean;
}

export type LeadScoreBreakdown = Record<string, number>;

export interface LeadScoreResult {
  score: number;
  band: ScoreBand;
  breakdown: LeadScoreBreakdown;
}

const TIMELINE_POINTS: Record<Timeline, number> = {
  ASAP: 25,
  "1_3_MONTHS": 15,
  "3_6_MONTHS": 8,
  EVALUATING: 4,
};

/** Derivación de aportes lowers the net price, so it closes more often. */
const INCOME_POINTS: Record<IncomeType, number> = {
  RELACION_DEPENDENCIA: 20,
  MONOTRIBUTO: 18,
  SERVICIO_DOMESTICO: 12,
  AUTONOMO: 10,
  PARTICULAR: 10,
};

const MAX_SCORE = 100;

export function scoreToBand(score: number): ScoreBand {
  if (score >= 80) return "HOT";
  if (score >= 60) return "HIGH";
  if (score >= 30) return "MEDIUM";
  return "LOW";
}

/**
 * Transparent lead scoring: each factor contributes fixed points.
 * Total is clamped to 0–100; band derived from thresholds.
 */
export function computeLeadScore(input: LeadScoreInput): LeadScoreResult {
  const breakdown: LeadScoreBreakdown = {
    timeline: input.timeline ? TIMELINE_POINTS[input.timeline] ?? 0 : 0,
    familyGroup: (input.familyMembersWithAge ?? 0) > 0 ? 15 : 0,
    incomeType: input.incomeType ? INCOME_POINTS[input.incomeType] ?? 0 : 0,
    zone: input.zone?.trim() ? 10 : 0,
    interestedProvider: input.hasInterestedProvider ? 10 : 0,
    email: input.hasEmail ? 5 : 0,
    whatsappResponded: input.whatsappResponded ? 10 : 0,
    docsAvailable: input.docsAvailable ? 5 : 0,
  };

  const raw = Object.values(breakdown).reduce((sum, n) => sum + n, 0);
  const score = Math.min(Math.max(raw, 0), MAX_SCORE);

  return { score, band: scoreToBand(score), breakdown };
}
