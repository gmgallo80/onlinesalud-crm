import { and, asc, desc, eq, gte, isNull, lt, lte, or, SQL } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { contacts, leads, tasks, users } from "@/db/schema";
import {
  canAssignTaskToOthers,
  canViewAllLeads,
  canViewLead,
  canViewTask,
} from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";
import type { TaskPriority, TaskSource, TaskStatus, TaskType } from "@/types";
import { logActivity } from "@/services/activities";

export type TaskListItem = {
  id: string;
  title: string;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;
  source: TaskSource;
  notes: string | null;
  dueAt: Date | null;
  completedAt: Date | null;
  completedById: string | null;
  leadId: string | null;
  assignedToId: string | null;
  assigneeName: string | null;
  contactName: string | null;
  neighborhood: string | null;
  isOverdue: boolean;
};

/**
 * Assignee for system-generated (AI / automation) tasks: the lead's owner, or
 * null when the lead is unassigned — same as manual unassigned work.
 */
export async function automaticTaskAssigneeForLead(
  db: DbClient,
  orgId: string,
  leadId: string
): Promise<string | null> {
  const [row] = await db
    .select({ assignedToId: leads.assignedToId })
    .from(leads)
    .where(and(eq(leads.id, leadId), eq(leads.organizationId, orgId)))
    .limit(1);
  return row?.assignedToId ?? null;
}

export function isTaskOverdue(task: {
  status: string;
  dueAt: Date | null;
}, now = new Date()): boolean {
  return task.status === "PENDING" && task.dueAt != null && task.dueAt < now;
}

function combineDue(date: string, time?: string | null): Date {
  const t = time?.trim() ? time.trim() : "09:00";
  return new Date(`${date}T${t}:00`);
}

async function assertLeadAccess(
  db: Database,
  session: SessionUser,
  dbUserId: string | null,
  orgId: string,
  leadId: string
) {
  const lead = await db.query.leads.findFirst({
    where: and(eq(leads.id, leadId), eq(leads.organizationId, orgId)),
    columns: { id: true, assignedToId: true },
  });
  if (!lead || !canViewLead(session, lead, dbUserId)) {
    throw new Error("FORBIDDEN_LEAD");
  }
  return lead;
}

async function resolveAssignee(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    requestedAssigneeId?: string | null;
  }
): Promise<string> {
  if (!canAssignTaskToOthers(input.session.role)) {
    if (!input.dbUserId) throw new Error("USER_REQUIRED");
    if (
      input.requestedAssigneeId &&
      input.requestedAssigneeId !== input.dbUserId
    ) {
      throw new Error("FORBIDDEN_ASSIGNEE");
    }
    return input.dbUserId;
  }

  const assigneeId = input.requestedAssigneeId ?? input.dbUserId;
  if (!assigneeId) throw new Error("ASSIGNEE_REQUIRED");

  const assignee = await db.query.users.findFirst({
    where: and(
      eq(users.id, assigneeId),
      eq(users.organizationId, input.orgId),
      eq(users.isActive, true)
    ),
    columns: { id: true, role: true },
  });
  if (!assignee) throw new Error("ASSIGNEE_NOT_FOUND");

  // MANAGER: prefer agents; still allow any active org user for ops flexibility
  return assignee.id;
}

export async function createManualTask(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    title: string;
    leadId: string;
    assignedToId?: string | null;
    dueDate: string;
    dueTime?: string | null;
    type?: TaskType;
    priority?: TaskPriority;
    notes?: string | null;
  }
): Promise<{ taskId: string }> {
  const title = input.title.trim();
  if (!title) throw new Error("TITLE_REQUIRED");
  if (!input.dueDate) throw new Error("DUE_REQUIRED");

  await assertLeadAccess(db, input.session, input.dbUserId, input.orgId, input.leadId);

  const assignedToId = await resolveAssignee(db, {
    session: input.session,
    dbUserId: input.dbUserId,
    orgId: input.orgId,
    requestedAssigneeId: input.assignedToId,
  });

  const dueAt = combineDue(input.dueDate, input.dueTime);

  const [row] = await db
    .insert(tasks)
    .values({
      organizationId: input.orgId,
      leadId: input.leadId,
      assignedToId,
      title,
      type: input.type ?? "FOLLOW_UP",
      priority: input.priority ?? "MEDIUM",
      status: "PENDING",
      source: "MANUAL",
      notes: input.notes?.trim() || null,
      dueAt,
    })
    .returning({ id: tasks.id });

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    actorUserId: input.dbUserId,
    type: "task_created",
    description: `Tarea creada: ${title}`,
    metadata: {
      task_id: row.id,
      assignee_user_id: assignedToId,
      source: "MANUAL",
      type: input.type ?? "FOLLOW_UP",
    },
  });

  return { taskId: row.id };
}

export async function updateTask(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    taskId: string;
    title: string;
    assignedToId?: string | null;
    dueDate: string;
    dueTime?: string | null;
    type?: TaskType;
    priority?: TaskPriority;
    notes?: string | null;
    status?: TaskStatus;
  }
): Promise<void> {
  const existing = await db.query.tasks.findFirst({
    where: and(eq(tasks.id, input.taskId), eq(tasks.organizationId, input.orgId)),
  });
  if (!existing) throw new Error("TASK_NOT_FOUND");
  if (!canViewTask(input.session, existing, input.dbUserId)) {
    throw new Error("FORBIDDEN_TASK");
  }

  const title = input.title.trim();
  if (!title) throw new Error("TITLE_REQUIRED");
  if (!input.dueDate) throw new Error("DUE_REQUIRED");

  const assignedToId = await resolveAssignee(db, {
    session: input.session,
    dbUserId: input.dbUserId,
    orgId: input.orgId,
    requestedAssigneeId: input.assignedToId ?? existing.assignedToId,
  });

  const dueAt = combineDue(input.dueDate, input.dueTime);
  const status = input.status ?? existing.status;

  await db
    .update(tasks)
    .set({
      title,
      assignedToId,
      type: input.type ?? existing.type,
      priority: input.priority ?? existing.priority,
      notes: input.notes?.trim() || null,
      dueAt,
      status,
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, input.taskId));

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: existing.leadId,
    actorUserId: input.dbUserId,
    type: "task_updated",
    description: `Tarea actualizada: ${title}`,
    metadata: { task_id: input.taskId, assignee_user_id: assignedToId },
  });
}

export async function completeTask(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    taskId: string;
    actorName: string;
  }
): Promise<{ completedAt: Date }> {
  const existing = await db.query.tasks.findFirst({
    where: and(eq(tasks.id, input.taskId), eq(tasks.organizationId, input.orgId)),
  });
  if (!existing) throw new Error("TASK_NOT_FOUND");
  if (!canViewTask(input.session, existing, input.dbUserId)) {
    throw new Error("FORBIDDEN_TASK");
  }

  const completedAt = new Date();
  await db
    .update(tasks)
    .set({
      status: "COMPLETED",
      completedAt,
      completedById: input.dbUserId,
      updatedAt: completedAt,
    })
    .where(eq(tasks.id, input.taskId));

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: existing.leadId,
    actorUserId: input.dbUserId,
    type: "task_completed",
    description: `${input.actorName} completó: ${existing.title}`,
    metadata: {
      task_id: input.taskId,
      assignee_user_id: existing.assignedToId,
      completed_at: completedAt.toISOString(),
    },
  });

  return { completedAt };
}

export async function cancelTask(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    taskId: string;
    actorName: string;
  }
): Promise<void> {
  const existing = await db.query.tasks.findFirst({
    where: and(eq(tasks.id, input.taskId), eq(tasks.organizationId, input.orgId)),
  });
  if (!existing) throw new Error("TASK_NOT_FOUND");
  if (!canViewTask(input.session, existing, input.dbUserId)) {
    throw new Error("FORBIDDEN_TASK");
  }

  await db
    .update(tasks)
    .set({
      status: "CANCELLED",
      updatedAt: new Date(),
    })
    .where(eq(tasks.id, input.taskId));

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: existing.leadId,
    actorUserId: input.dbUserId,
    type: "task_cancelled",
    description: `${input.actorName} canceló: ${existing.title}`,
    metadata: {
      task_id: input.taskId,
      assignee_user_id: existing.assignedToId,
    },
  });
}

export type TaskBucket = "overdue" | "today" | "upcoming" | "completed" | "all";

export async function listTasks(
  db: Database,
  input: {
    orgId: string;
    session: SessionUser;
    dbUserId: string | null;
    bucket?: TaskBucket;
    assigneeId?: string | null;
    type?: TaskType | null;
    status?: TaskStatus | null;
    limit?: number;
  }
): Promise<TaskListItem[]> {
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const conditions: SQL[] = [eq(tasks.organizationId, input.orgId)];

  if (!canViewAllLeads(input.session.role)) {
    if (!input.dbUserId) {
      conditions.push(eq(tasks.id, "00000000-0000-0000-0000-000000000000"));
    } else {
      conditions.push(eq(tasks.assignedToId, input.dbUserId));
    }
  } else if (input.assigneeId && input.assigneeId !== "all") {
    conditions.push(eq(tasks.assignedToId, input.assigneeId));
  }

  if (input.type) conditions.push(eq(tasks.type, input.type));
  if (input.status) conditions.push(eq(tasks.status, input.status));

  const bucket = input.bucket ?? "all";
  if (bucket === "overdue") {
    conditions.push(eq(tasks.status, "PENDING"), lt(tasks.dueAt, now));
  } else if (bucket === "today") {
    conditions.push(
      eq(tasks.status, "PENDING"),
      gte(tasks.dueAt, todayStart),
      lte(tasks.dueAt, todayEnd)
    );
  } else if (bucket === "upcoming") {
    conditions.push(
      eq(tasks.status, "PENDING"),
      or(gte(tasks.dueAt, todayEnd), isNull(tasks.dueAt))!
    );
  } else if (bucket === "completed") {
    conditions.push(eq(tasks.status, "COMPLETED"));
  }

  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      type: tasks.type,
      status: tasks.status,
      priority: tasks.priority,
      source: tasks.source,
      notes: tasks.notes,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      completedById: tasks.completedById,
      leadId: tasks.leadId,
      assignedToId: tasks.assignedToId,
      assigneeName: users.fullName,
      contactFirstName: contacts.firstName,
      contactLastName: contacts.lastName,
      neighborhood: leads.zone,
    })
    .from(tasks)
    .leftJoin(users, eq(tasks.assignedToId, users.id))
    .leftJoin(leads, eq(tasks.leadId, leads.id))
    .leftJoin(contacts, eq(leads.contactId, contacts.id))
    .where(and(...conditions))
    .orderBy(asc(tasks.dueAt), desc(tasks.createdAt))
    .limit(input.limit ?? 100);

  return rows.map((r) => {
    const contactName = [r.contactFirstName, r.contactLastName]
      .filter(Boolean)
      .join(" ")
      .trim();
    return {
      id: r.id,
      title: r.title,
      type: r.type as TaskType,
      status: r.status as TaskStatus,
      priority: r.priority as TaskPriority,
      source: (r.source ?? "MANUAL") as TaskSource,
      notes: r.notes,
      dueAt: r.dueAt,
      completedAt: r.completedAt,
      completedById: r.completedById,
      leadId: r.leadId,
      assignedToId: r.assignedToId,
      assigneeName: r.assigneeName,
      contactName: contactName || null,
      neighborhood: r.neighborhood,
      isOverdue: isTaskOverdue(
        { status: r.status, dueAt: r.dueAt },
        now
      ),
    };
  });
}
