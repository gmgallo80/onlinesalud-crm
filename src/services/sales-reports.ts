/**
 * Loads opportunity facts for the sales reports and dashboard, scoped by
 * organization, commercial classification (LEAD only) and ownership (a seller
 * sees only their opportunities). All maths lives in features/reports/sales-metrics.
 */

import { and, asc, count, eq, gte, inArray, isNull, lt, lte, type SQL } from "drizzle-orm";

import type { DbClient } from "@/db";
import { attributions, campaigns, healthProviders, leads, pipelineHistory, tasks, users } from "@/db/schema";
import {
  computeFunnel,
  conversionByProvider,
  conversionBySeller,
  conversionBySource,
  lostReasonBreakdown,
  salesInRange,
  timeInStages,
  type LeadFact,
  type StageEvent,
} from "@/features/reports/sales-metrics";
import { formatDateKey } from "@/lib/datetime";
import type { SessionUser } from "@/lib/auth/types";
import { leadOwnershipCondition } from "@/services/ownership";
import type { LeadStage, LostReason } from "@/types";

export type ReportScope = {
  orgId: string;
  role: SessionUser["role"];
  dbUserId: string | null;
  /** Optional filters. */
  sellerId?: string | null;
  providerId?: string | null;
};

function scopeConditions(scope: ReportScope): SQL[] {
  const conds: SQL[] = [eq(leads.organizationId, scope.orgId), eq(leads.commercialClassification, "LEAD")];
  const own = leadOwnershipCondition(scope.role, scope.dbUserId);
  if (own) conds.push(own);
  if (scope.sellerId === "none") conds.push(isNull(leads.assignedToId));
  else if (scope.sellerId) conds.push(eq(leads.assignedToId, scope.sellerId));
  if (scope.providerId) conds.push(eq(leads.quotedProviderId, scope.providerId));
  return conds;
}

async function loadFacts(db: DbClient, where: SQL[]): Promise<LeadFact[]> {
  const rows = await db
    .select({
      id: leads.id,
      stage: leads.stage,
      createdAt: leads.createdAt,
      assignedToId: leads.assignedToId,
      assigneeName: users.fullName,
      quotedProviderId: leads.quotedProviderId,
      quotedProviderName: healthProviders.name,
      source: leads.source,
      campaignId: leads.campaignId,
      campaignName: campaigns.name,
      utmSource: attributions.firstSource,
      enrollmentDate: leads.enrollmentDate,
      quotedAmount: leads.quotedAmount,
      lostReason: leads.lostReason,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedToId))
    .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId))
    .leftJoin(campaigns, eq(campaigns.id, leads.campaignId))
    .leftJoin(attributions, eq(attributions.leadId, leads.id))
    .where(and(...where))
    .limit(20000);
  return rows.map((r) => ({
    id: r.id,
    stage: r.stage as LeadStage,
    createdAt: r.createdAt,
    assignedToId: r.assignedToId,
    assigneeName: r.assigneeName,
    quotedProviderId: r.quotedProviderId,
    quotedProviderName: r.quotedProviderName,
    source: r.source,
    campaignId: r.campaignId,
    campaignName: r.campaignName,
    utmSource: r.utmSource,
    enrollmentDate: r.enrollmentDate,
    quotedAmount: r.quotedAmount == null ? null : Number(r.quotedAmount),
    lostReason: (r.lostReason as LostReason | null) ?? null,
  }));
}

async function loadEvents(db: DbClient, orgId: string, leadIds: string[]): Promise<StageEvent[]> {
  if (leadIds.length === 0) return [];
  const out: StageEvent[] = [];
  for (let i = 0; i < leadIds.length; i += 1000) {
    const chunk = leadIds.slice(i, i + 1000);
    const rows = await db
      .select({ leadId: pipelineHistory.leadId, toStage: pipelineHistory.toStage, createdAt: pipelineHistory.createdAt })
      .from(pipelineHistory)
      .where(and(eq(pipelineHistory.organizationId, orgId), inArray(pipelineHistory.leadId, chunk)))
      .orderBy(asc(pipelineHistory.createdAt));
    for (const r of rows) out.push({ leadId: r.leadId, toStage: r.toStage as LeadStage, createdAt: r.createdAt });
  }
  return out;
}

export type SalesReport = Awaited<ReturnType<typeof loadSalesReport>>;

/**
 * Cohort = opportunities created in [start, end]. Sales = WON with fecha de
 * alta in the same range (independent of when the lead was created).
 */
export async function loadSalesReport(
  db: DbClient,
  scope: ReportScope,
  range: { start: Date; end: Date; timeZone: string }
) {
  const base = scopeConditions(scope);
  const cohort = await loadFacts(db, [...base, gte(leads.createdAt, range.start), lte(leads.createdAt, range.end)]);
  const fromYmd = formatDateKey(range.start, range.timeZone);
  const toYmd = formatDateKey(range.end, range.timeZone);
  const wonInRange = await loadFacts(db, [
    ...base,
    eq(leads.stage, "WON"),
    gte(leads.enrollmentDate, fromYmd),
    lte(leads.enrollmentDate, toYmd),
  ]);
  const events = await loadEvents(db, scope.orgId, cohort.map((l) => l.id));

  return {
    fromYmd,
    toYmd,
    cohortSize: cohort.length,
    funnel: computeFunnel(cohort, events),
    bySeller: conversionBySeller(cohort, events),
    byProvider: conversionByProvider(cohort, events),
    bySource: conversionBySource(cohort, events),
    stageTimes: timeInStages(cohort, events),
    lostReasons: lostReasonBreakdown(cohort),
    sales: salesInRange(wonInRange, fromYmd, toYmd),
  };
}

/** Small numbers for the home panel. */
export async function loadHomeCounters(db: DbClient, scope: ReportScope, now: Date) {
  const base = scopeConditions(scope);
  const open: LeadStage[] = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED"];
  const byStage = await db
    .select({ stage: leads.stage, c: count() })
    .from(leads)
    .where(and(...base, inArray(leads.stage, open), isNull(leads.archivedAt)))
    .groupBy(leads.stage);
  const [unassigned] = await db
    .select({ c: count() })
    .from(leads)
    .where(and(...base, inArray(leads.stage, open), isNull(leads.assignedToId), isNull(leads.archivedAt)));

  const dayEnd = new Date(now.getTime() + 24 * 3600_000);
  const taskScope: SQL[] = [eq(tasks.organizationId, scope.orgId), inArray(tasks.status, ["PENDING", "IN_PROGRESS"])];
  if (scope.role === "AGENT") {
    taskScope.push(scope.dbUserId ? eq(tasks.assignedToId, scope.dbUserId) : eq(tasks.id, "00000000-0000-0000-0000-000000000000"));
  }
  const [overdue] = await db.select({ c: count() }).from(tasks).where(and(...taskScope, lt(tasks.dueAt, now)));
  const [dueSoon] = await db
    .select({ c: count() })
    .from(tasks)
    .where(and(...taskScope, gte(tasks.dueAt, now), lte(tasks.dueAt, dayEnd)));

  const openByStage = Object.fromEntries(byStage.map((r) => [r.stage, Number(r.c)])) as Partial<Record<LeadStage, number>>;
  return {
    openByStage,
    openTotal: Object.values(openByStage).reduce((a, b) => a + (b ?? 0), 0),
    unassigned: Number(unassigned?.c ?? 0),
    tasksOverdue: Number(overdue?.c ?? 0),
    tasksNext24h: Number(dueSoon?.c ?? 0),
  };
}
