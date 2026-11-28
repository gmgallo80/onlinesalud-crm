/**
 * Persist qualification state on conversations.awaiting_field +
 * conversation_summaries.extracted_data (no new migration).
 */

import { desc, eq, and } from "drizzle-orm";

import type { DbClient } from "@/db";
import { conversationSummaries, conversations, healthProviders, leads, tasks } from "@/db/schema";
import { familyFromAges, normalizeFamilyGroup, summarizeFamilyGroup } from "@/features/leads/family-group";
import { computeLeadScore } from "@/services/scoring";
import { isIncomeType, INCOME_TYPE_LABELS, type FamilyMember, type Timeline } from "@/types";
import type {
  CommercialExtraction,
  CrmFieldConfidenceMap,
} from "@/features/assistant/extraction";
import { buildHandoffPlan } from "@/features/assistant/handoff";
import { automaticTaskAssigneeForLead } from "@/services/tasks";

export const QUALIFICATION_EXTRACT_KIND = "assistant_qualification" as const;

export type StoredQualificationPayload = {
  kind: typeof QUALIFICATION_EXTRACT_KIND;
  fields: Partial<CommercialExtraction>;
  fieldConfidence: CrmFieldConfidenceMap;
  status?: "in_progress" | "complete";
  lastReason?: string;
};

export async function loadQualificationState(
  db: DbClient,
  conversationId: string
): Promise<{
  fields: Partial<CommercialExtraction>;
  fieldConfidence: CrmFieldConfidenceMap;
  summaryId: string | null;
}> {
  const rows = await db
    .select()
    .from(conversationSummaries)
    .where(eq(conversationSummaries.conversationId, conversationId))
    .orderBy(desc(conversationSummaries.createdAt))
    .limit(10);

  for (const row of rows) {
    const data = (row.extractedData ?? {}) as Partial<StoredQualificationPayload>;
    if (data.kind === QUALIFICATION_EXTRACT_KIND && data.fields) {
      return {
        fields: data.fields,
        fieldConfidence: data.fieldConfidence ?? {},
        summaryId: row.id,
      };
    }
  }

  return { fields: {}, fieldConfidence: {}, summaryId: null };
}

export async function saveQualificationState(
  db: DbClient,
  conversationId: string,
  fields: Partial<CommercialExtraction>,
  fieldConfidence: CrmFieldConfidenceMap,
  opts?: {
    status?: "in_progress" | "complete";
    reason?: string;
    summaryId?: string | null;
  }
): Promise<string> {
  const payload: StoredQualificationPayload = {
    kind: QUALIFICATION_EXTRACT_KIND,
    fields,
    fieldConfidence,
    status: opts?.status ?? "in_progress",
    lastReason: opts?.reason,
  };

  const summaryText = [
    fields.ages?.length ? summarizeFamilyGroup(familyFromAges(fields.ages)) : null,
    fields.incomeType && isIncomeType(fields.incomeType) ? INCOME_TYPE_LABELS[fields.incomeType] : null,
    fields.zone,
    fields.providerInterest,
  ]
    .filter(Boolean)
    .join(" · ");

  const conf = String(
    Math.min(
      0.99,
      Object.values(fieldConfidence).reduce((a, b) => Math.max(a, b ?? 0), 0) ||
        0.5
    )
  );

  if (opts?.summaryId) {
    await db
      .update(conversationSummaries)
      .set({
        extractedData: payload,
        summary: summaryText || "Calificación de cotización en curso",
        confidence: conf,
      })
      .where(eq(conversationSummaries.id, opts.summaryId));
    return opts.summaryId;
  }

  const inserted = await db
    .insert(conversationSummaries)
    .values({
      conversationId,
      summary: summaryText || "Calificación de cotización en curso",
      extractedData: payload,
      confidence: conf,
    })
    .returning({ id: conversationSummaries.id });

  return inserted[0]?.id ?? "";
}

export async function setConversationAwaitingField(
  db: DbClient,
  conversationId: string,
  awaitingField: string | null
): Promise<void> {
  await db
    .update(conversations)
    .set({ awaitingField, updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
}

export async function applyQualificationSoftHandoff(
  db: DbClient,
  params: {
    organizationId: string;
    conversationId: string;
    leadId: string | null;
    reason: string;
  }
): Promise<{ taskCreated: boolean }> {
  const handoff = buildHandoffPlan({
    reason: params.reason,
    priority: "MEDIUM",
    createTask: Boolean(params.leadId),
  });

  await db
    .update(conversations)
    .set({
      needsHuman: true,
      needsHumanReason: params.reason,
      needsHumanPriority: handoff.priority,
      autoReplyBlocked: true,
      awaitingField: null,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, params.conversationId));

  if (!params.leadId) return { taskCreated: false };

  const existing = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.organizationId, params.organizationId),
        eq(tasks.leadId, params.leadId),
        eq(tasks.source, "AI"),
        eq(tasks.type, "QUOTE"),
        eq(tasks.status, "PENDING")
      )
    )
    .limit(1);

  if (existing.length > 0) return { taskCreated: false };

  await db.insert(tasks).values({
    organizationId: params.organizationId,
    leadId: params.leadId,
    assignedToId: await automaticTaskAssigneeForLead(
      db,
      params.organizationId,
      params.leadId
    ),
    type: "QUOTE",
    status: "PENDING",
    priority: handoff.priority,
    source: "AI",
    title: "Preparar cotización — lead calificado por la IA",
    notes: params.reason,
    dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  return { taskCreated: true };
}


/**
 * Copies qualified data to the opportunity, ONLY into empty fields: what a
 * seller typed always wins. Re-scores the lead. Never touches health notes.
 */
export async function applyQualificationToLead(
  db: DbClient,
  params: { organizationId: string; leadId: string | null; fields: Partial<CommercialExtraction> }
): Promise<string[]> {
  if (!params.leadId) return [];
  const lead = await db.query.leads.findFirst({
    where: and(eq(leads.id, params.leadId), eq(leads.organizationId, params.organizationId)),
  });
  if (!lead) return [];

  const f = params.fields;
  const patch: Record<string, unknown> = {};
  if ((!lead.familyGroup || lead.familyGroup.length === 0) && f.ages?.length) {
    patch.familyGroup = familyFromAges(f.ages);
  }
  if (!lead.incomeType && f.incomeType && isIncomeType(f.incomeType)) patch.incomeType = f.incomeType;
  if (!lead.zone && f.zone) patch.zone = f.zone.slice(0, 80);
  if (!lead.timeline && f.timeframe && ["ASAP", "1_3_MONTHS", "3_6_MONTHS", "EVALUATING"].includes(f.timeframe)) {
    patch.timeline = f.timeframe as Timeline;
  }
  if (!lead.interestedProviderId && f.providerInterest && f.providerInterest !== "Sin preferencia") {
    const providers = await db
      .select({ id: healthProviders.id, name: healthProviders.name })
      .from(healthProviders)
      .where(eq(healthProviders.organizationId, params.organizationId));
    const wanted = f.providerInterest.toLowerCase();
    const match = providers.find((p) => p.name.toLowerCase() === wanted);
    if (match) patch.interestedProviderId = match.id;
  }

  const changed = Object.keys(patch);
  if (changed.length === 0) return [];

  const family = (patch.familyGroup as FamilyMember[] | undefined) ?? lead.familyGroup ?? [];
  const score = computeLeadScore({
    timeline: (patch.timeline as Timeline | undefined) ?? lead.timeline,
    familyMembersWithAge: family.filter((m) => m.age != null).length,
    incomeType: (patch.incomeType as typeof lead.incomeType | undefined) ?? lead.incomeType,
    zone: (patch.zone as string | undefined) ?? lead.zone,
    hasInterestedProvider: Boolean(patch.interestedProviderId ?? lead.interestedProviderId),
    whatsappResponded: true,
  });

  await db
    .update(leads)
    .set({
      ...patch,
      score: score.score,
      scoreBand: score.band,
      scoreBreakdown: score.breakdown,
      updatedAt: new Date(),
    })
    .where(eq(leads.id, lead.id));
  return changed;
}

export { familyFromAges };
