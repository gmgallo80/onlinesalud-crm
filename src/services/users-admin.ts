import { and, asc, count, eq, ne } from "drizzle-orm";

import type { Database } from "@/db";
import { leads, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { canManageUsers } from "@/lib/auth/policies";
import { isUserRole, type SessionUser, type UserRole } from "@/lib/auth/types";
import { normalizeEmail } from "@/lib/email";
import { logActivity } from "@/services/activities";
import { assignLead } from "@/services/ownership";

export type SafeUserRow = {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  assignedLeadsCount: number;
};

/** Strip secrets — never include passwordHash. */
export function toSafeUser(row: {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  assignedLeadsCount?: number;
}): SafeUserRow {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    role: row.role,
    isActive: row.isActive,
    createdAt: row.createdAt,
    assignedLeadsCount: row.assignedLeadsCount ?? 0,
  };
}

export function assertCanManageUsers(role: UserRole): void {
  if (!canManageUsers(role)) {
    throw new Error("FORBIDDEN_USERS");
  }
}

export async function countAssignedLeads(
  db: Database,
  orgId: string,
  userId: string
): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(leads)
    .where(and(eq(leads.organizationId, orgId), eq(leads.assignedToId, userId)));
  return row?.count ?? 0;
}

export async function listUsersForAdmin(
  db: Database,
  orgId: string,
  actorRole: UserRole
): Promise<SafeUserRow[]> {
  assertCanManageUsers(actorRole);

  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.organizationId, orgId))
    .orderBy(asc(users.fullName));

  const leadCounts = await db
    .select({
      assignedToId: leads.assignedToId,
      count: count(),
    })
    .from(leads)
    .where(eq(leads.organizationId, orgId))
    .groupBy(leads.assignedToId);

  const countByUser = new Map<string, number>();
  for (const row of leadCounts) {
    if (row.assignedToId) {
      countByUser.set(row.assignedToId, row.count);
    }
  }

  return rows.map((r) =>
    toSafeUser({
      ...r,
      role: r.role as UserRole,
      assignedLeadsCount: countByUser.get(r.id) ?? 0,
    })
  );
}

export async function createUser(
  db: Database,
  input: {
    orgId: string;
    actor: SessionUser;
    actorUserId: string | null;
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
  }
): Promise<SafeUserRow> {
  assertCanManageUsers(input.actor.role);
  if (!isUserRole(input.role)) throw new Error("ROLE_INVALID");

  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  if (!fullName) throw new Error("NAME_REQUIRED");
  if (!email || !email.includes("@")) throw new Error("EMAIL_INVALID");
  if (!input.password || input.password.length < 8) {
    throw new Error("PASSWORD_TOO_SHORT");
  }

  const existing = await db.query.users.findFirst({
    where: and(eq(users.organizationId, input.orgId), eq(users.email, email)),
    columns: { id: true },
  });
  if (existing) throw new Error("EMAIL_EXISTS");

  const passwordHash = await hashPassword(input.password);

  const [row] = await db
    .insert(users)
    .values({
      organizationId: input.orgId,
      fullName,
      email,
      passwordHash,
      role: input.role,
      isActive: true,
    })
    .returning({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
    });

  await logActivity(db, {
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    type: "user_created",
    description: `${input.actor.fullName} creó usuario ${fullName} (${input.role})`,
    metadata: {
      user_id: row.id,
      role: input.role,
      email,
    },
  });

  return toSafeUser({ ...row, role: row.role as UserRole, assignedLeadsCount: 0 });
}

export async function updateUser(
  db: Database,
  input: {
    orgId: string;
    actor: SessionUser;
    actorUserId: string | null;
    userId: string;
    fullName: string;
    email: string;
    role: UserRole;
    isActive: boolean;
    /** Required when demoting/deactivating a user who still owns leads */
    confirmWithAssignedLeads?: boolean;
    reassignToUserId?: string | null;
  }
): Promise<SafeUserRow & { warning?: string }> {
  assertCanManageUsers(input.actor.role);

  const target = await db.query.users.findFirst({
    where: and(eq(users.id, input.userId), eq(users.organizationId, input.orgId)),
  });
  if (!target) throw new Error("USER_NOT_FOUND");

  if (!isUserRole(input.role)) throw new Error("ROLE_INVALID");

  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  if (!fullName) throw new Error("NAME_REQUIRED");
  if (!email || !email.includes("@")) throw new Error("EMAIL_INVALID");

  const emailOwner = await db.query.users.findFirst({
    where: and(
      eq(users.organizationId, input.orgId),
      eq(users.email, email),
      ne(users.id, input.userId)
    ),
    columns: { id: true },
  });
  if (emailOwner) throw new Error("EMAIL_EXISTS");

  const assignedCount = await countAssignedLeads(db, input.orgId, input.userId);
  const roleChanging = target.role !== input.role;
  const deactivating = target.isActive && !input.isActive;
  const needsLeadDecision =
    assignedCount > 0 && (roleChanging || deactivating);

  if (needsLeadDecision && !input.confirmWithAssignedLeads && !input.reassignToUserId) {
    throw new Error(`HAS_ASSIGNED_LEADS:${assignedCount}`);
  }

  if (input.reassignToUserId) {
    const leadRows = await db
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(eq(leads.organizationId, input.orgId), eq(leads.assignedToId, input.userId))
      );

    for (const lead of leadRows) {
      await assignLead({
        db,
        orgId: input.orgId,
        leadId: lead.id,
        newAssigneeUserId: input.reassignToUserId,
        actorUserId: input.actorUserId,
        actorRole: input.actor.role,
        actorName: input.actor.fullName,
      });
    }
  }

  // Prevent leaving org without an active ADMIN
  if (
    target.role === "ADMIN" &&
    target.isActive &&
    (input.role !== "ADMIN" || !input.isActive)
  ) {
    const [adminCount] = await db
      .select({ count: count() })
      .from(users)
      .where(
        and(
          eq(users.organizationId, input.orgId),
          eq(users.role, "ADMIN"),
          eq(users.isActive, true),
          ne(users.id, input.userId)
        )
      );
    if ((adminCount?.count ?? 0) < 1) {
      throw new Error("LAST_ADMIN");
    }
  }

  const [row] = await db
    .update(users)
    .set({
      fullName,
      email,
      role: input.role,
      isActive: input.isActive,
      updatedAt: new Date(),
    })
    .where(eq(users.id, input.userId))
    .returning({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      createdAt: users.createdAt,
    });

  const remainingAssigned = await countAssignedLeads(db, input.orgId, input.userId);

  await logActivity(db, {
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    type: deactivating ? "user_deactivated" : "user_updated",
    description: deactivating
      ? `${input.actor.fullName} desactivó a ${fullName}`
      : `${input.actor.fullName} actualizó a ${fullName}`,
    metadata: {
      user_id: input.userId,
      previous_role: target.role,
      new_role: input.role,
      previous_active: target.isActive,
      new_active: input.isActive,
      reassigned_to: input.reassignToUserId ?? null,
      remaining_assigned_leads: remainingAssigned,
    },
  });

  return toSafeUser({
    ...row,
    role: row.role as UserRole,
    assignedLeadsCount: remainingAssigned,
  });
}

export async function resetUserPassword(
  db: Database,
  input: {
    orgId: string;
    actor: SessionUser;
    actorUserId: string | null;
    userId: string;
    newPassword: string;
  }
): Promise<{ ok: true }> {
  assertCanManageUsers(input.actor.role);

  if (!input.newPassword || input.newPassword.length < 8) {
    throw new Error("PASSWORD_TOO_SHORT");
  }

  const target = await db.query.users.findFirst({
    where: and(eq(users.id, input.userId), eq(users.organizationId, input.orgId)),
    columns: { id: true, fullName: true },
  });
  if (!target) throw new Error("USER_NOT_FOUND");

  const passwordHash = await hashPassword(input.newPassword);

  await db
    .update(users)
    .set({ passwordHash, updatedAt: new Date() })
    .where(eq(users.id, input.userId));

  await logActivity(db, {
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    type: "user_password_reset",
    description: `${input.actor.fullName} restableció la contraseña de ${target.fullName}`,
    metadata: { user_id: input.userId },
  });

  return { ok: true };
}

/** Public shape for assignment selectors — id + name only. */
export function toAssigneeOption(row: { id: string; fullName: string }) {
  return { id: row.id, fullName: row.fullName };
}
