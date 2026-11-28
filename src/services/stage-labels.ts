import { and, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import { settings } from "@/db/schema";
import { LEAD_STAGE_LABELS, PIPELINE_STAGES, type LeadStage } from "@/types";

export const STAGE_LABELS_SETTINGS_KEY = "pipeline_stage_labels";

export type StageLabels = Record<LeadStage, string>;

/** Merges stored overrides over the defaults; ignores unknown keys and blanks. */
export function mergeStageLabels(stored: unknown): StageLabels {
  const out: StageLabels = { ...LEAD_STAGE_LABELS };
  if (!stored || typeof stored !== "object") return out;
  for (const stage of PIPELINE_STAGES) {
    const v = (stored as Record<string, unknown>)[stage];
    if (typeof v === "string" && v.trim()) out[stage] = v.trim().slice(0, 40);
  }
  return out;
}

/** Organization stage names (Configuración → Etapas). Never throws: defaults on error. */
export async function getStageLabels(db: DbClient, orgId: string): Promise<StageLabels> {
  try {
    const [row] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(and(eq(settings.organizationId, orgId), eq(settings.key, STAGE_LABELS_SETTINGS_KEY)))
      .limit(1);
    return mergeStageLabels(row?.value);
  } catch {
    return { ...LEAD_STAGE_LABELS };
  }
}

export async function saveStageLabels(
  db: DbClient,
  orgId: string,
  labels: Partial<Record<LeadStage, string>>
): Promise<StageLabels> {
  const merged = mergeStageLabels(labels);
  const value: Record<string, string> = {};
  for (const stage of PIPELINE_STAGES) {
    if (merged[stage] !== LEAD_STAGE_LABELS[stage]) value[stage] = merged[stage];
  }
  await db
    .insert(settings)
    .values({ organizationId: orgId, key: STAGE_LABELS_SETTINGS_KEY, value })
    .onConflictDoUpdate({
      target: [settings.organizationId, settings.key],
      set: { value, updatedAt: new Date() },
    });
  return merged;
}
