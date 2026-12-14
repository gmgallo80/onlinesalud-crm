import { and, eq, gte, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { contacts, healthPlans, healthProviders, leads, tasks, users } from "@/db/schema";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import type { SessionUser } from "@/lib/auth/types";
import { formatDateKey } from "@/lib/datetime";
import { leadOwnershipCondition } from "@/services/ownership";
import { isIncomeType, type LeadStage } from "@/types";

/** Won opportunities stay on the board for this many days after their last change. */
export const WON_VISIBLE_DAYS = 45;

export const BOARD_COLUMNS = ["RECONTACTED", "NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED", "WON", "NO_RESPONSE", "DISCARDED"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export const BOARD_DATE_PRESETS = { "7d": "7 días", "30d": "30 días", "90d": "90 días", month: "Este mes", ytd: "Año", all: "Todo" } as const;
export type BoardDatePreset = keyof typeof BOARD_DATE_PRESETS;
export const BOARD_ACTION_FILTERS = { overdue: "En retraso", today: "Hoy", next: "Próxima", none: "Sin acción" } as const;
export type BoardActionFilter = keyof typeof BOARD_ACTION_FILTERS;

export type BoardFilters = {
  sellerId: string | null;
  source: string | null;
  incomeType: string | null;
  zone: string | null;
  capMin: number | null;
  responded: "yes" | "no" | null;
  interested: boolean;
  onlyNew: boolean;
  preset: BoardDatePreset;
  action: BoardActionFilter | null;
  q: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function one(p: Record<string, string | string[] | undefined>, k: string): string | null {
  const v = p[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim().slice(0, 100) : null;
}

export function parseBoardFilters(p: Record<string, string | string[] | undefined>): BoardFilters {
  const cap = Number(one(p, "cap"));
  const preset = one(p, "fecha");
  const action = one(p, "accion");
  const responded = one(p, "respondio");
  const seller = one(p, "vendedor");
  const income = one(p, "situacion");
  return {
    sellerId: seller === "_sin" || (seller && UUID.test(seller)) ? seller : null,
    source: one(p, "fuente"),
    incomeType: income && isIncomeType(income) ? income : null,
    zone: one(p, "zona"),
    capMin: Number.isInteger(cap) && cap > 0 ? Math.min(cap, 30) : null,
    responded: responded === "yes" || responded === "no" ? responded : null,
    interested: one(p, "interesado") === "1",
    onlyNew: one(p, "nuevo") === "1",
    preset: preset && preset in BOARD_DATE_PRESETS ? (preset as BoardDatePreset) : "all",
    action: action && action in BOARD_ACTION_FILTERS ? (action as BoardActionFilter) : null,
    q: one(p, "q"),
  };
}

function createdSince(preset: BoardDatePreset, now: Date): Date | null {
  const day = 86_400_000;
  if (preset === "7d") return new Date(now.getTime() - 7 * day);
  if (preset === "30d") return new Date(now.getTime() - 30 * day);
  if (preset === "90d") return new Date(now.getTime() - 90 * day);
  const today = formatDateKey(now);
  if (preset === "month") return new Date(`${today.slice(0, 7)}-01T03:00:00Z`);
  if (preset === "ytd") return new Date(`${today.slice(0, 4)}-01-01T03:00:00Z`);
  return null;
}

export type BoardCard = {
  id: string;
  column: BoardColumn;
  stage: LeadStage;
  score: number;
  scoreBand: "LOW" | "MEDIUM" | "HIGH" | "HOT";
  firstName: string | null;
  lastName: string | null;
  phone: string;
  capitas: number;
  familySummary: string | null;
  zone: string | null;
  incomeType: string | null;
  source: string | null;
  provider: string | null;
  plan: string | null;
  quotedAmount: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  createdAt: Date;
  isNew: boolean;
  responded: boolean;
  interested: boolean;
  quotedWithoutPlan: boolean;
  nextActionAt: Date | null;
  actionState: "overdue" | "today" | "next" | "none";
};

function columnOf(stage: LeadStage, lostReason: string | null, reengagedAt: Date | null): BoardColumn {
  if (stage === "LOST") return lostReason === "NO_RESPONSE" ? "NO_RESPONSE" : "DISCARDED";
  // Came back through a campaign: stays in Recontactados until the seller moves it on.
  if (stage === "NEW" && reengagedAt) return "RECONTACTED";
  return stage as BoardColumn;
}

/** Opportunities on the board (scoped to the viewer), with the next pending task of each. */
export async function loadBoard(db: Database, input: { orgId: string; role: SessionUser["role"]; dbUserId: string | null; filters: BoardFilters; now?: Date }) {
  const now = input.now ?? new Date();
  const f = input.filters;
  const conds: (SQL | undefined)[] = [
    eq(leads.organizationId, input.orgId),
    eq(leads.commercialClassification, "LEAD"),
    isNull(leads.archivedAt),
    leadOwnershipCondition(input.role, input.dbUserId),
    or(ne(leads.stage, "WON"), gte(leads.updatedAt, new Date(now.getTime() - WON_VISIBLE_DAYS * 86_400_000))),
  ];
  if (f.sellerId === "_sin") conds.push(isNull(leads.assignedToId));
  else if (f.sellerId) conds.push(eq(leads.assignedToId, f.sellerId));
  if (f.source) conds.push(eq(leads.source, f.source));
  if (f.incomeType) conds.push(sql`${leads.incomeType}::text = ${f.incomeType}`);
  if (f.zone) conds.push(ilike(sql`coalesce(${leads.zone}, '')`, `%${f.zone.replace(/[\\%_]/g, "\\$&")}%`));
  if (f.capMin) conds.push(sql`greatest(1, jsonb_array_length(coalesce(${leads.familyGroup}, '[]'::jsonb))) >= ${f.capMin}`);
  if (f.responded === "yes") conds.push(eq(leads.responded, true));
  if (f.responded === "no") conds.push(eq(leads.responded, false));
  if (f.interested) conds.push(eq(leads.interested, true));
  if (f.onlyNew) conds.push(and(isNull(leads.firstOpenedAt), sql`${leads.assignedToId} is not null`));
  const since = createdSince(f.preset, now);
  if (since) conds.push(gte(leads.createdAt, since));
  if (f.q) {
    const q = `%${f.q.slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(or(ilike(sql`concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})`, q), ilike(contacts.phone, q), ilike(sql`coalesce(${leads.observations}, '')`, q)));
  }

  const rows = await db.select({
    id: leads.id, stage: leads.stage, lostReason: leads.lostReason, score: leads.score, scoreBand: leads.scoreBand,
    firstName: contacts.firstName, lastName: contacts.lastName, phone: contacts.phone, familyGroup: leads.familyGroup,
    zone: leads.zone, incomeType: leads.incomeType, source: leads.source, provider: healthProviders.name, plan: healthPlans.name,
    quotedProviderId: leads.quotedProviderId, quotedPlanId: leads.quotedPlanId, quotedAmount: leads.quotedAmount,
    assigneeId: leads.assignedToId, assigneeName: users.fullName, createdAt: leads.createdAt, firstOpenedAt: leads.firstOpenedAt,
    responded: leads.responded, interested: leads.interested, reengagedAt: leads.reengagedAt,
  })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .leftJoin(healthProviders, eq(leads.quotedProviderId, healthProviders.id))
    .leftJoin(healthPlans, eq(leads.quotedPlanId, healthPlans.id))
    .leftJoin(users, eq(leads.assignedToId, users.id))
    .where(and(...conds))
    .orderBy(sql`${leads.createdAt} desc`)
    .limit(3000);

  const ids = rows.map((r) => r.id);
  const next = new Map<string, Date>();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const t = await db.select({ leadId: tasks.leadId, due: sql<Date | null>`min(${tasks.dueAt})` })
      .from(tasks)
      .where(and(eq(tasks.organizationId, input.orgId), inArray(tasks.leadId, chunk), inArray(tasks.status, ["PENDING", "IN_PROGRESS"])))
      .groupBy(tasks.leadId);
    for (const r of t) if (r.leadId && r.due) next.set(r.leadId, new Date(r.due));
  }

  const todayKey = formatDateKey(now);
  const cards: BoardCard[] = rows.map((r) => {
    const due = next.get(r.id) ?? null;
    const actionState: BoardCard["actionState"] = !due ? "none" : due < now ? "overdue" : formatDateKey(due) === todayKey ? "today" : "next";
    const family = Array.isArray(r.familyGroup) ? r.familyGroup : [];
    return {
      id: r.id,
      column: columnOf(r.stage, r.lostReason, r.reengagedAt),
      stage: r.stage,
      score: r.score,
      scoreBand: r.scoreBand,
      firstName: r.firstName,
      lastName: r.lastName,
      phone: r.phone,
      capitas: Math.max(1, family.length),
      familySummary: summarizeFamilyGroup(family) || null,
      zone: r.zone,
      incomeType: r.incomeType,
      source: r.source,
      provider: r.provider,
      plan: r.plan,
      quotedAmount: r.quotedAmount,
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeName,
      createdAt: r.createdAt,
      isNew: !r.firstOpenedAt && Boolean(r.assigneeId),
      responded: r.responded,
      interested: r.interested,
      quotedWithoutPlan: r.stage === "QUOTED" && !r.quotedPlanId,
      nextActionAt: due,
      actionState,
    };
  });
  return f.action ? cards.filter((c) => c.actionState === f.action) : cards;
}

export async function listBoardSources(db: Database, orgId: string): Promise<string[]> {
  const rows = await db.selectDistinct({ s: leads.source }).from(leads).where(and(eq(leads.organizationId, orgId), sql`${leads.source} is not null`));
  return rows.map((r) => r.s!).filter(Boolean).sort();
}
