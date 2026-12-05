import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, notExists, sql, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { sales } from "@/db/sales";
import { contacts, conversations, leads, tasks } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/types";
import { canViewAllConversations, canViewAllLeads } from "@/lib/auth/policies";
import { formatDateKey } from "@/lib/datetime";
import { leadOwnershipCondition } from "@/services/ownership";
import type { LeadStage } from "@/types";

const OPEN: LeadStage[] = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED"];
const NONE = "00000000-0000-0000-0000-000000000000";

export type MyDayScope = { orgId: string; role: SessionUser["role"]; dbUserId: string | null };

/** "Inicio" del vendedor: lo que tiene que hacer hoy y lo que quedó colgado. */
export async function loadMyDay(db: Database, scope: MyDayScope, now = new Date()) {
  const own = leadOwnershipCondition(scope.role, scope.dbUserId);
  const openLeads: (SQL | undefined)[] = [eq(leads.organizationId, scope.orgId), eq(leads.commercialClassification, "LEAD"), isNull(leads.archivedAt), inArray(leads.stage, OPEN), own];
  // Tasks: sellers see theirs; managers see their own agenda too (team view lives in Tareas).
  const myTasks: SQL[] = [eq(tasks.organizationId, scope.orgId), inArray(tasks.status, ["PENDING", "IN_PROGRESS"]), eq(tasks.assignedToId, scope.dbUserId ?? NONE)];
  const today = formatDateKey(now);
  const endOfToday = new Date(`${today}T23:59:59.999-03:00`);

  const pendingTask = db.select({ x: sql`1` }).from(tasks)
    .where(and(eq(tasks.leadId, leads.id), inArray(tasks.status, ["PENDING", "IN_PROGRESS"])));

  const taskFields = { id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, leadId: tasks.leadId, firstName: contacts.firstName, lastName: contacts.lastName };
  const taskQuery = () => db.select(taskFields).from(tasks)
    .leftJoin(leads, eq(leads.id, tasks.leadId))
    .leftJoin(contacts, eq(contacts.id, leads.contactId));

  const monthStart = `${today.slice(0, 7)}-01`;
  const salesScope: SQL[] = [eq(sales.organizationId, scope.orgId), gte(sales.closedAt, monthStart), sql`${sales.status} <> 'CANCELLED'`];
  if (!canViewAllLeads(scope.role)) salesScope.push(eq(sales.sellerId, scope.dbUserId ?? NONE));

  const convScope: SQL[] = [eq(conversations.organizationId, scope.orgId), gt(conversations.unreadCount, 0)];
  if (!canViewAllConversations(scope.role)) convScope.push(eq(conversations.assignedToId, scope.dbUserId ?? NONE));

  const [pipeline, withoutAction, unopened, overdueCount, todayCount, overdue, todayList, nextList, monthSales, unread, unreadList] = await Promise.all([
    db.select({ c: count() }).from(leads).where(and(...openLeads)),
    db.select({ stage: leads.stage, c: count() }).from(leads).where(and(...openLeads, notExists(pendingTask))).groupBy(leads.stage),
    db.select({ c: count() }).from(leads).where(and(...openLeads, isNull(leads.firstOpenedAt), sql`${leads.assignedToId} is not null`)),
    db.select({ c: count() }).from(tasks).where(and(...myTasks, lt(tasks.dueAt, now))),
    db.select({ c: count() }).from(tasks).where(and(...myTasks, gte(tasks.dueAt, now), lt(tasks.dueAt, endOfToday))),
    taskQuery().where(and(...myTasks, lt(tasks.dueAt, now))).orderBy(asc(tasks.dueAt)).limit(5),
    taskQuery().where(and(...myTasks, gte(tasks.dueAt, now), lt(tasks.dueAt, endOfToday))).orderBy(asc(tasks.dueAt)).limit(10),
    taskQuery().where(and(...myTasks, gte(tasks.dueAt, endOfToday))).orderBy(asc(tasks.dueAt)).limit(5),
    db.select({ c: count(), capitas: sql<number>`coalesce(sum(${sales.capitas}), 0)::int`, billed: sql<string>`coalesce(sum(${sales.finalFee}), 0)` }).from(sales).where(and(...salesScope)),
    db.select({ c: count() }).from(conversations).where(and(...convScope)),
    db.select({ id: conversations.id, preview: conversations.lastMessagePreview, at: conversations.lastMessageAt, unread: conversations.unreadCount, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(conversations).leftJoin(contacts, eq(contacts.id, conversations.contactId)).where(and(...convScope)).orderBy(desc(conversations.lastMessageAt)).limit(5),
  ]);

  const byStage = Object.fromEntries(withoutAction.map((r) => [r.stage, Number(r.c)])) as Partial<Record<LeadStage, number>>;
  return {
    pipelineActive: Number(pipeline[0]?.c ?? 0),
    withoutAction: { total: Object.values(byStage).reduce((a, b) => a + (b ?? 0), 0), byStage },
    unopened: Number(unopened[0]?.c ?? 0),
    tasksOverdue: Number(overdueCount[0]?.c ?? 0),
    tasksToday: Number(todayCount[0]?.c ?? 0),
    overdue,
    today: todayList,
    next: nextList,
    month: { sales: Number(monthSales[0]?.c ?? 0), capitas: Number(monthSales[0]?.capitas ?? 0), billed: monthSales[0]?.billed ?? "0" },
    unread: Number(unread[0]?.c ?? 0),
    unreadList,
  };
}
