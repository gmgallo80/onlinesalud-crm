import { and, asc, eq, gte, lte, sql, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { sales, userActivityDays } from "@/db/sales";
import { healthProviders, leads, pipelineHistory, users } from "@/db/schema";
import { formatDateKey } from "@/lib/datetime";
import { canViewAllLeads } from "@/lib/auth/policies";
import type { ReportScope } from "@/services/sales-reports";
import { leadOwnershipCondition } from "@/services/ownership";
import type { LostReason } from "@/types";

const NONE = "00000000-0000-0000-0000-000000000000";

function leadScope(scope: ReportScope): (SQL | undefined)[] {
  const c: (SQL | undefined)[] = [eq(leads.organizationId, scope.orgId), eq(leads.commercialClassification, "LEAD"), leadOwnershipCondition(scope.role, scope.dbUserId)];
  if (scope.sellerId === "none") c.push(sql`${leads.assignedToId} is null`);
  else if (scope.sellerId) c.push(eq(leads.assignedToId, scope.sellerId));
  if (scope.providerId) c.push(eq(leads.quotedProviderId, scope.providerId));
  return c;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** "1 h 05", "2 d 3 h", "12 min". */
export function formatDuration(minutes: number | null): string {
  if (minutes == null) return "—";
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
  const d = Math.floor(m / (24 * 60));
  return `${d} d ${Math.floor((m % (24 * 60)) / 60)} h`;
}

/**
 * Operational reports for the period: handling time (creation → first human action),
 * discards by reason and seller, never-responded, liquidation status and connection activity.
 */
export async function loadOpsReport(db: Database, scope: ReportScope, range: { start: Date; end: Date; timeZone: string }) {
  const base = leadScope(scope);

  // Tiempo de gestión: leads created in the period.
  const created = await db.select({ seller: users.fullName, createdAt: leads.createdAt, firstActionAt: leads.firstActionAt })
    .from(leads).leftJoin(users, eq(users.id, leads.assignedToId))
    .where(and(...base, gte(leads.createdAt, range.start), lte(leads.createdAt, range.end)));
  const handlingBySeller = new Map<string, { minutes: number[]; pending: number }>();
  for (const r of created) {
    const key = r.seller ?? "Sin vendedor";
    const e = handlingBySeller.get(key) ?? { minutes: [], pending: 0 };
    if (r.firstActionAt) e.minutes.push(Math.max(0, (r.firstActionAt.getTime() - r.createdAt.getTime()) / 60_000));
    else e.pending++;
    handlingBySeller.set(key, e);
  }
  const allMinutes = [...handlingBySeller.values()].flatMap((e) => e.minutes);
  const handling = {
    medianMinutes: median(allMinutes),
    avgMinutes: allMinutes.length ? allMinutes.reduce((a, b) => a + b, 0) / allMinutes.length : null,
    pending: [...handlingBySeller.values()].reduce((a, e) => a + e.pending, 0),
    rows: [...handlingBySeller.entries()].map(([seller, e]) => ({
      seller, handled: e.minutes.length, pending: e.pending, medianMinutes: median(e.minutes),
      avgMinutes: e.minutes.length ? e.minutes.reduce((a, b) => a + b, 0) / e.minutes.length : null,
    })).sort((a, b) => (a.medianMinutes ?? Infinity) - (b.medianMinutes ?? Infinity)),
  };

  // Descartes / nunca respondieron: moves to LOST during the period (current reason of the opportunity).
  const lost = await db.select({ seller: users.fullName, reason: leads.lostReason, auto: sql<boolean>`${pipelineHistory.changedById} is null` })
    .from(pipelineHistory)
    .innerJoin(leads, and(eq(leads.id, pipelineHistory.leadId), eq(leads.organizationId, scope.orgId)))
    .leftJoin(users, eq(users.id, leads.assignedToId))
    .where(and(...base, eq(pipelineHistory.organizationId, scope.orgId), eq(pipelineHistory.toStage, "LOST"), gte(pipelineHistory.createdAt, range.start), lte(pipelineHistory.createdAt, range.end)));
  const reasons = new Map<string, number>();
  const bySellerReason = new Map<string, Map<string, number>>();
  let noResponseAuto = 0;
  for (const r of lost) {
    const reason = (r.reason ?? "OTHER") as LostReason;
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    const seller = r.seller ?? "Sin vendedor";
    const m = bySellerReason.get(seller) ?? new Map<string, number>();
    m.set(reason, (m.get(reason) ?? 0) + 1);
    bySellerReason.set(seller, m);
    if (reason === "NO_RESPONSE" && r.auto) noResponseAuto++;
  }
  const discards = {
    total: lost.length,
    reasons: [...reasons.entries()].map(([reason, n]) => ({ reason: reason as LostReason, n })).sort((a, b) => b.n - a.n),
    bySeller: [...bySellerReason.entries()].map(([seller, m]) => ({ seller, counts: Object.fromEntries(m) as Partial<Record<LostReason, number>>, total: [...m.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total),
    noResponse: reasons.get("NO_RESPONSE") ?? 0,
    noResponseAuto,
  };

  // Liquidación: sales closed up to the end of the previous month.
  const salesScope: SQL[] = [eq(sales.organizationId, scope.orgId), sql`${sales.status} <> 'CANCELLED'`];
  if (!canViewAllLeads(scope.role)) salesScope.push(eq(sales.sellerId, scope.dbUserId ?? NONE));
  else if (scope.sellerId && scope.sellerId !== "none") salesScope.push(eq(sales.sellerId, scope.sellerId));
  if (scope.providerId) salesScope.push(eq(sales.providerId, scope.providerId));
  const saleRows = await db.select({ closedAt: sales.closedAt, liquidatedAt: sales.liquidatedAt, liquidatedAmount: sales.liquidatedAmount, capitas: sales.capitas, provider: healthProviders.name, seller: users.fullName })
    .from(sales).leftJoin(healthProviders, eq(healthProviders.id, sales.providerId)).leftJoin(users, eq(users.id, sales.sellerId))
    .where(and(...salesScope));
  const today = formatDateKey(new Date(), range.timeZone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthsBack = (n: number) => {
    const [y, m] = monthStart.split("-").map(Number) as [number, number];
    const t = y * 12 + (m - 1) - n;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
  };
  const windows = [1, 3, 6, 12].map((n) => {
    const from = monthsBack(n);
    const inWindow = saleRows.filter((s) => s.closedAt >= from && s.closedAt < monthStart);
    return { months: n, total: inWindow.length, pending: inWindow.filter((s) => !s.liquidatedAt).length };
  });
  const fromYmd = formatDateKey(range.start, range.timeZone);
  const toYmd = formatDateKey(range.end, range.timeZone);
  const liquidated = saleRows.filter((s) => s.liquidatedAt && s.liquidatedAt >= fromYmd && s.liquidatedAt <= toYmd);
  const group = (key: "provider" | "seller") => {
    const m = new Map<string, { sales: number; capitas: number; amount: number }>();
    for (const s of liquidated) {
      const k = s[key] ?? "—";
      const e = m.get(k) ?? { sales: 0, capitas: 0, amount: 0 };
      e.sales++;
      e.capitas += s.capitas;
      e.amount += Number(s.liquidatedAmount ?? 0);
      m.set(k, e);
    }
    return [...m.entries()].map(([label, e]) => ({ label, ...e })).sort((a, b) => b.amount - a.amount);
  };
  const liquidation = {
    amount: liquidated.reduce((a, s) => a + Number(s.liquidatedAmount ?? 0), 0),
    sales: liquidated.length,
    capitas: liquidated.reduce((a, s) => a + s.capitas, 0),
    windows,
    byProvider: group("provider"),
    bySeller: group("seller"),
  };

  return { handling, discards, liquidation };
}

/** Connection activity per user for one local day (managers see everyone, sellers themselves). */
export async function loadActivityDay(db: Database, scope: ReportScope, day: string) {
  const conds: SQL[] = [eq(userActivityDays.organizationId, scope.orgId), eq(userActivityDays.day, day)];
  if (!canViewAllLeads(scope.role)) conds.push(eq(userActivityDays.userId, scope.dbUserId ?? NONE));
  return db.select({ name: users.fullName, first: userActivityDays.firstSeenAt, last: userActivityDays.lastSeenAt, seconds: userActivityDays.activeSeconds })
    .from(userActivityDays).innerJoin(users, eq(users.id, userActivityDays.userId))
    .where(and(...conds)).orderBy(asc(userActivityDays.firstSeenAt));
}

/** Records a heartbeat: first/last seen of the day and active time (gaps over 5 min don't count). */
export async function recordPresence(db: Database, input: { orgId: string; userId: string; now?: Date }) {
  const now = input.now ?? new Date();
  const day = formatDateKey(now);
  await db.insert(userActivityDays).values({ userId: input.userId, organizationId: input.orgId, day, firstSeenAt: now, lastSeenAt: now, activeSeconds: 0 })
    .onConflictDoUpdate({
      target: [userActivityDays.userId, userActivityDays.day],
      set: {
        lastSeenAt: now,
        activeSeconds: sql`${userActivityDays.activeSeconds} + case when extract(epoch from (${now.toISOString()}::timestamptz - ${userActivityDays.lastSeenAt})) between 0 and 300 then floor(extract(epoch from (${now.toISOString()}::timestamptz - ${userActivityDays.lastSeenAt})))::int else 0 end`,
      },
    });
}


