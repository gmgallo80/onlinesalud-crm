/**
 * Versioned AI model pricing — never hardcode rates in business logic.
 */

export type ModelPricingRow = {
  provider: string;
  model: string;
  inputUsdPer1M: number;
  cachedInputUsdPer1M?: number | null;
  outputUsdPer1M: number;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
};

export function findActivePricing(
  rows: ModelPricingRow[],
  provider: string,
  model: string,
  at = new Date()
): ModelPricingRow | null {
  const candidates = rows
    .filter(
      (r) =>
        r.provider === provider &&
        r.model === model &&
        r.effectiveFrom <= at &&
        (!r.effectiveTo || r.effectiveTo > at)
    )
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  return candidates[0] ?? null;
}

export function estimateCostUsd(
  pricing: ModelPricingRow | null,
  usage: {
    inputTokens?: number | null;
    cachedInputTokens?: number | null;
    outputTokens?: number | null;
  }
): number | null {
  if (!pricing) return null;
  const input = usage.inputTokens ?? 0;
  const cached = usage.cachedInputTokens ?? 0;
  const output = usage.outputTokens ?? 0;
  const cachedRate = pricing.cachedInputUsdPer1M ?? pricing.inputUsdPer1M;
  const cost =
    (input / 1_000_000) * pricing.inputUsdPer1M +
    (cached / 1_000_000) * cachedRate +
    (output / 1_000_000) * pricing.outputUsdPer1M;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export type CostBucket = {
  totalCostUsd: number;
  runs: number;
  skipped: number;
  byModel: Record<string, { costUsd: number; runs: number }>;
};

/** Simulation audit rows must never count toward productive cost metrics. */
export function isSimulationAssistantRun(run: {
  metadata?: unknown;
}): boolean {
  if (!run.metadata || typeof run.metadata !== "object") return false;
  const meta = run.metadata as Record<string, unknown>;
  return meta.executionMode === "SIMULATION" || meta.simulation === true;
}

export function aggregateAssistantCosts(
  runs: Array<{
    model?: string | null;
    estimatedCostUsd?: number | null | string;
    assistantSkipped?: boolean;
    createdAt: Date;
    metadata?: unknown;
  }>,
  options: { from: Date; to: Date }
): CostBucket {
  const bucket: CostBucket = {
    totalCostUsd: 0,
    runs: 0,
    skipped: 0,
    byModel: {},
  };
  for (const run of runs) {
    if (isSimulationAssistantRun(run)) continue;
    if (run.createdAt < options.from || run.createdAt > options.to) continue;
    bucket.runs += 1;
    if (run.assistantSkipped) bucket.skipped += 1;
    const cost = Number(run.estimatedCostUsd ?? 0) || 0;
    bucket.totalCostUsd += cost;
    const model = run.model ?? "unknown";
    if (!bucket.byModel[model]) bucket.byModel[model] = { costUsd: 0, runs: 0 };
    bucket.byModel[model]!.costUsd += cost;
    bucket.byModel[model]!.runs += 1;
  }
  bucket.totalCostUsd = Math.round(bucket.totalCostUsd * 1_000_000) / 1_000_000;
  return bucket;
}

export function isBudgetHardLimitReached(
  spentUsd: number,
  monthlyAiBudgetUsd: number,
  hardLimitEnabled: boolean
): boolean {
  if (!hardLimitEnabled) return false;
  return spentUsd >= monthlyAiBudgetUsd;
}

export function isBudgetWarning(
  spentUsd: number,
  monthlyAiBudgetUsd: number,
  warningThresholdPercent: number
): boolean {
  if (monthlyAiBudgetUsd <= 0) return false;
  return (spentUsd / monthlyAiBudgetUsd) * 100 >= warningThresholdPercent;
}
