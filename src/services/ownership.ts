import { and, asc, eq, SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { leads, users } from "@/db/schema";
import {
  canAssignLead,
  canViewAllLeads,
  canViewLead,
} from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";
import { displayName } from "@/lib/utils";
import { logActivity } from "@/services/activities";

/**
 * SQL condition: AGENT sees only own leads; MANAGER/ADMIN see all.
 * Unassigned (NULL) is never visible to AGENT.
 */
export function leadOwnershipCondition(
  role: SessionUser["role"],
  dbUserId: string | null
): SQL | undefined {
  if (canViewAllLeads(role)) return undefined;
  if (!dbUserId) {
    // Fail closed: no matchable assignee → empty result
    return eq(leads.id, "00000000-0000-0000-0000-000000000000");
  }
  return eq(leads.assignedToId, dbUserId);
}

export async function assertCanAccessLead(
  db: Database,
  input: {
    session: SessionUser;
    dbUserId: string | null;
    orgId: string;
    leadId: string;
  }
): Promise<{ id: string; assignedToId: string | null }> {
  const lead = await db.query.leads.findFirst({
    where: and(
      eq(leads.id, input.leadId),
      eq(leads.organizationId, input.orgId)
    ),
    columns: { id: true, assignedToId: true },
  });

  if (!lead || !canViewLead(input.session, lead, input.dbUserId)) {
    throw new Error("FORBIDDEN_LEAD");
  }

  return lead;
}

export interface AssignLeadInput {
  db: Database;
  orgId: string;
  leadId: string;
  newAssigneeUserId: string | null;
  actorUserId: string | null;
  actorRole: SessionUser["role"];
  actorName: string;
}

export interface AssignLeadResult {
  previousAssigneeUserId: string | null;
  newAssigneeUserId: string | null;
}

async function userLabel(
  db: Database,
  orgId: string,
  userId: string | null
): Promise<string> {
  if (!userId) return "Sin asignar";
  const row = await db.query.users.findFirst({
    where: and(eq(users.id, userId), eq(users.organizationId, orgId)),
    columns: { fullName: true, email: true },
  });
  if (!row) return "usuario desconocido";
  return row.fullName?.trim() || row.email;
}

/**
 * Assign or reassign a lead. Requires `canAssignLead` (ADMIN, MANAGER, CONTACT_MANAGER).
 * Writes lead_assigned / lead_reassigned activity with full history metadata.
 */
export async function assignLead(
  input: AssignLeadInput
): Promise<AssignLeadResult> {
  if (!canAssignLead(input.actorRole)) {
    throw new Error("FORBIDDEN_ASSIGN");
  }

  const lead = await input.db.query.leads.findFirst({
    where: and(
      eq(leads.id, input.leadId),
      eq(leads.organizationId, input.orgId)
    ),
    with: { contact: true },
  });

  if (!lead) {
    throw new Error("LEAD_NOT_FOUND");
  }

  const previous = lead.assignedToId ?? null;
  const next = input.newAssigneeUserId;

  if (previous === next) {
    return { previousAssigneeUserId: previous, newAssigneeUserId: next };
  }

  if (next) {
    const assignee = await input.db.query.users.findFirst({
      where: and(
        eq(users.id, next),
        eq(users.organizationId, input.orgId),
        eq(users.isActive, true)
      ),
      columns: { id: true },
    });
    if (!assignee) {
      throw new Error("ASSIGNEE_NOT_FOUND");
    }
  }

  await input.db
    .update(leads)
    .set({ assignedToId: next, updatedAt: new Date() })
    .where(eq(leads.id, input.leadId));

  const leadName = displayName(
    lead.contact?.firstName ?? null,
    lead.contact?.lastName ?? null
  );
  const prevLabel = await userLabel(input.db, input.orgId, previous);
  const nextLabel = await userLabel(input.db, input.orgId, next);
  const isReassign = previous != null;

  await logActivity(input.db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    contactId: lead.contactId,
    actorUserId: input.actorUserId,
    type: isReassign ? "lead_reassigned" : "lead_assigned",
    description: isReassign
      ? `${input.actorName} reasignó ${leadName} de ${prevLabel} a ${nextLabel}`
      : `${input.actorName} asignó ${leadName} a ${nextLabel}`,
    metadata: {
      previous_assignee_user_id: previous,
      new_assignee_user_id: next,
      changed_by_user_id: input.actorUserId,
      lead_id: input.leadId,
    },
  });

  return { previousAssigneeUserId: previous, newAssigneeUserId: next };
}

/**
 * Selector labels: the name, plus the email only when another active user
 * shares that name — otherwise two "Agente Demo" options are indistinguishable.
 */
export function distinctAssigneeLabels(
  rows: Array<{ id: string; fullName: string; email: string }>
): Array<{ id: string; fullName: string }> {
  const key = (name: string) => name.trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(key(r.fullName), (counts.get(key(r.fullName)) ?? 0) + 1);
  return rows.map((r) => ({
    id: r.id,
    fullName: (counts.get(key(r.fullName)) ?? 0) > 1 ? `${r.fullName} (${r.email})` : r.fullName,
  }));
}

export async function listAssignableUsers(
  db: Database,
  orgId: string
): Promise<Array<{ id: string; fullName: string }>> {
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
    })
    .from(users)
    .where(and(eq(users.organizationId, orgId), eq(users.isActive, true)))
    .orderBy(asc(users.fullName), asc(users.email));

  return distinctAssigneeLabels(rows);
}
