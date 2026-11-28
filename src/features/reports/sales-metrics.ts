/**
 * Pure sales metrics for health-plan opportunities. No DB: the loaders in
 * `services/sales-reports.ts` feed these functions, and tests call them
 * directly.
 */

import type { LeadStage, LostReason } from "@/types";

/** Funnel order (LOST is not a step). */
export const FUNNEL_STAGES: LeadStage[] = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED", "WON"];
/** Stages whose time we measure (time spent before leaving them). */
export const TIMED_STAGES: LeadStage[] = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED"];

export type LeadFact = {
  id: string;
  stage: LeadStage;
  createdAt: Date;
  assignedToId: string | null;
  assigneeName: string | null;
  quotedProviderId: string | null;
  quotedProviderName: string | null;
  source: string | null;
  campaignId: string | null;
  campaignName: string | null;
  utmSource: string | null;
  /** YYYY-MM-DD */
  enrollmentDate: string | null;
  quotedAmount: number | null;
  lostReason: LostReason | null;
};

export type StageEvent = { leadId: string; toStage: LeadStage; createdAt: Date };

const DAY = 86_400_000;

function stageIndex(stage: LeadStage): number {
  return FUNNEL_STAGES.indexOf(stage);
}

/** Furthest funnel step each lead ever reached (current stage or any history entry). */
export function furthestStageByLead(leads: LeadFact[], events: StageEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of leads) out.set(l.id, Math.max(0, stageIndex(l.stage)));
  for (const e of events) {
    const cur = out.get(e.leadId);
    if (cur === undefined) continue;
    const idx = stageIndex(e.toStage);
    if (idx > cur) out.set(e.leadId, idx);
  }
  return out;
}

export type FunnelStep = { stage: LeadStage; reached: number; current: number; rateFromPrevious: number | null };

/**
 * Cohort funnel: how many of the leads reached each step (by history, so a
 * lost lead still counts for the steps it passed), and how many are there now.
 */
export function computeFunnel(leads: LeadFact[], events: StageEvent[]): { steps: FunnelStep[]; lost: number; total: number } {
  const furthest = furthestStageByLead(leads, events);
  const steps: FunnelStep[] = FUNNEL_STAGES.map((stage, i) => {
    const reached = [...furthest.values()].filter((v) => v >= i).length;
    return { stage, reached, current: leads.filter((l) => l.stage === stage).length, rateFromPrevious: null };
  });
  for (let i = 1; i < steps.length; i++) {
    const prev = steps[i - 1]!.reached;
    steps[i]!.rateFromPrevious = prev > 0 ? steps[i]!.reached / prev : null;
  }
  return { steps, lost: leads.filter((l) => l.stage === "LOST").length, total: leads.length };
}

export type ConversionRow = {
  key: string;
  label: string;
  leads: number;
  quoted: number;
  won: number;
  lost: number;
  /** won / leads */
  conversion: number | null;
  /** Sum of the monthly value of won opportunities. */
  wonAmount: number;
};

function groupConversion(
  leads: LeadFact[],
  events: StageEvent[],
  keyOf: (l: LeadFact) => { key: string; label: string }
): ConversionRow[] {
  const furthest = furthestStageByLead(leads, events);
  const quotedIdx = stageIndex("QUOTED");
  const rows = new Map<string, ConversionRow>();
  for (const l of leads) {
    const { key, label } = keyOf(l);
    const row = rows.get(key) ?? { key, label, leads: 0, quoted: 0, won: 0, lost: 0, conversion: null, wonAmount: 0 };
    row.leads += 1;
    if ((furthest.get(l.id) ?? 0) >= quotedIdx) row.quoted += 1;
    if (l.stage === "WON") {
      row.won += 1;
      row.wonAmount += l.quotedAmount ?? 0;
    }
    if (l.stage === "LOST") row.lost += 1;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map((r) => ({ ...r, conversion: r.leads > 0 ? r.won / r.leads : null }))
    .sort((a, b) => b.won - a.won || b.leads - a.leads || a.label.localeCompare(b.label));
}

export function conversionBySeller(leads: LeadFact[], events: StageEvent[]): ConversionRow[] {
  return groupConversion(leads, events, (l) =>
    l.assignedToId ? { key: l.assignedToId, label: l.assigneeName ?? "Vendedor" } : { key: "none", label: "Sin asignar" }
  );
}

export function conversionByProvider(leads: LeadFact[], events: StageEvent[]): ConversionRow[] {
  return groupConversion(leads, events, (l) =>
    l.quotedProviderId
      ? { key: l.quotedProviderId, label: l.quotedProviderName ?? "Prepaga" }
      : { key: "none", label: "Sin cotizar" }
  );
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  manual: "Carga manual",
  quote_form: "Formulario web",
  landing_form: "Formulario web",
};

export function sourceLabel(l: Pick<LeadFact, "campaignName" | "utmSource" | "source">): { key: string; label: string } {
  if (l.campaignName) return { key: `c:${l.campaignName}`, label: `Campaña: ${l.campaignName}` };
  if (l.utmSource) return { key: `u:${l.utmSource.toLowerCase()}`, label: `UTM: ${l.utmSource}` };
  const s = l.source ?? "sin_origen";
  return { key: `s:${s}`, label: SOURCE_LABELS[s] ?? (s === "sin_origen" ? "Sin origen" : s) };
}

export function conversionBySource(leads: LeadFact[], events: StageEvent[]): ConversionRow[] {
  return groupConversion(leads, events, sourceLabel);
}

/** Won with fecha de alta inside [fromYmd, toYmd] (inclusive). */
export function salesInRange(leads: LeadFact[], fromYmd: string, toYmd: string) {
  const sales = leads
    .filter((l) => l.stage === "WON" && l.enrollmentDate && l.enrollmentDate >= fromYmd && l.enrollmentDate <= toYmd)
    .sort((a, b) => (b.enrollmentDate ?? "").localeCompare(a.enrollmentDate ?? ""));
  return {
    count: sales.length,
    monthlyAmount: sales.reduce((sum, l) => sum + (l.quotedAmount ?? 0), 0),
    sales,
  };
}

export type StageTimeRow = { stage: LeadStage; samples: number; avgDays: number | null; medianDays: number | null };

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Days spent in each stage before the next change. Only completed stays count
 * (a lead still sitting in a stage is not a sample). Leads enter NEW at creation.
 */
export function timeInStages(leads: LeadFact[], events: StageEvent[]): { rows: StageTimeRow[]; daysToWon: { samples: number; avgDays: number | null; medianDays: number | null } } {
  const byLead = new Map<string, StageEvent[]>();
  for (const e of events) {
    const list = byLead.get(e.leadId) ?? [];
    list.push(e);
    byLead.set(e.leadId, list);
  }
  const durations = new Map<LeadStage, number[]>(TIMED_STAGES.map((s) => [s, []]));
  const toWon: number[] = [];
  for (const lead of leads) {
    const list = (byLead.get(lead.id) ?? []).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    let stage: LeadStage = "NEW";
    let since = lead.createdAt.getTime();
    for (const e of list) {
      const t = e.createdAt.getTime();
      if (t < since) continue;
      if (e.toStage === stage) continue;
      durations.get(stage)?.push((t - since) / DAY);
      if (e.toStage === "WON") toWon.push((t - lead.createdAt.getTime()) / DAY);
      stage = e.toStage;
      since = t;
    }
  }
  const rows = TIMED_STAGES.map((stage) => {
    const values = durations.get(stage) ?? [];
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const med = median(values);
    return { stage, samples: values.length, avgDays: avg == null ? null : round1(avg), medianDays: med == null ? null : round1(med) };
  });
  const avgWon = toWon.length ? toWon.reduce((a, b) => a + b, 0) / toWon.length : null;
  const medWon = median(toWon);
  return {
    rows,
    daysToWon: { samples: toWon.length, avgDays: avgWon == null ? null : round1(avgWon), medianDays: medWon == null ? null : round1(medWon) },
  };
}

export function lostReasonBreakdown(leads: LeadFact[]): { reason: LostReason | "UNSPECIFIED"; count: number }[] {
  const counts = new Map<LostReason | "UNSPECIFIED", number>();
  for (const l of leads) {
    if (l.stage !== "LOST") continue;
    const r = l.lostReason ?? "UNSPECIFIED";
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

export function formatRate(value: number | null): string {
  return value == null ? "—" : `${Math.round(value * 1000) / 10}%`;
}

export function formatDays(value: number | null): string {
  if (value == null) return "—";
  return value < 1 ? `${Math.round(value * 24)} h` : `${value} d`;
}
