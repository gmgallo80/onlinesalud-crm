"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canManageUsers } from "@/lib/auth/policies";
import {
  ForbiddenError,
  UnauthorizedError,
  requireCapabilityOrThrow,
} from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import type { UserRole } from "@/lib/auth/types";
import { getDefaultOrganizationId } from "@/lib/org";
import {
  createUser,
  listUsersForAdmin,
  resetUserPassword,
  updateUser,
  type SafeUserRow,
} from "@/services/users-admin";

function mapError(err: unknown): string {
  const msg = err instanceof Error ? err.message : "Error";
  if (msg === "FORBIDDEN_USERS") return "Acceso denegado";
  if (msg === "EMAIL_EXISTS") return "Ya existe un usuario con ese email";
  if (msg === "EMAIL_INVALID") return "Email inválido";
  if (msg === "ROLE_INVALID") return "Rol inválido";
  if (msg === "NAME_REQUIRED") return "El nombre es obligatorio";
  if (msg === "PASSWORD_TOO_SHORT") {
    return "La contraseña debe tener al menos 8 caracteres";
  }
  if (msg === "USER_NOT_FOUND") return "Usuario no encontrado";
  if (msg === "LAST_ADMIN") {
    return "No podés desactivar o degradar al último administrador activo";
  }
  if (msg.startsWith("HAS_ASSIGNED_LEADS:")) {
    const n = msg.split(":")[1] ?? "0";
    return `Este usuario tiene ${n} leads asignados. Confirmá la acción o reasigná los leads.`;
  }
  return msg;
}

function revalidateUsers() {
  revalidatePath("/admin/users");
  revalidatePath("/admin/leads");
  revalidatePath("/admin/inbox");
  revalidatePath("/admin/pipeline");
}

export async function listUsersAction(): Promise<{
  ok: boolean;
  users?: SafeUserRow[];
  error?: string;
}> {
  try {
    const session = await requireCapabilityOrThrow(canManageUsers);
    if (!isDbConfigured()) {
      return { ok: false, error: "Base de datos no configurada" };
    }
    const orgId = await getDefaultOrganizationId();
    const users = await listUsersForAdmin(db, orgId, session.role);
    return { ok: true, users };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return { ok: false, error: "No autorizado" };
    }
    if (err instanceof ForbiddenError) {
      return { ok: false, error: "Acceso denegado" };
    }
    return { ok: false, error: mapError(err) };
  }
}

export async function createUserAction(input: {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
}): Promise<{ ok: boolean; user?: SafeUserRow; error?: string }> {
  try {
    const session = await requireCapabilityOrThrow(canManageUsers);
    if (!isDbConfigured()) {
      return { ok: false, error: "Base de datos no configurada" };
    }
    const orgId = await getDefaultOrganizationId();
    const actorUserId = await resolveDbUserId(session);
    const user = await createUser(db, {
      orgId,
      actor: session,
      actorUserId,
      ...input,
    });
    revalidateUsers();
    return { ok: true, user };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return { ok: false, error: "No autorizado" };
    }
    if (err instanceof ForbiddenError) {
      return { ok: false, error: "Acceso denegado" };
    }
    return { ok: false, error: mapError(err) };
  }
}

export async function updateUserAction(input: {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  confirmWithAssignedLeads?: boolean;
  reassignToUserId?: string | null;
}): Promise<{ ok: boolean; user?: SafeUserRow; error?: string }> {
  try {
    const session = await requireCapabilityOrThrow(canManageUsers);
    if (!isDbConfigured()) {
      return { ok: false, error: "Base de datos no configurada" };
    }
    const orgId = await getDefaultOrganizationId();
    const actorUserId = await resolveDbUserId(session);
    const user = await updateUser(db, {
      orgId,
      actor: session,
      actorUserId,
      ...input,
    });
    revalidateUsers();
    return { ok: true, user };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return { ok: false, error: "No autorizado" };
    }
    if (err instanceof ForbiddenError) {
      return { ok: false, error: "Acceso denegado" };
    }
    return { ok: false, error: mapError(err) };
  }
}

export async function resetPasswordAction(input: {
  userId: string;
  newPassword: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const session = await requireCapabilityOrThrow(canManageUsers);
    if (!isDbConfigured()) {
      return { ok: false, error: "Base de datos no configurada" };
    }
    const orgId = await getDefaultOrganizationId();
    const actorUserId = await resolveDbUserId(session);
    await resetUserPassword(db, {
      orgId,
      actor: session,
      actorUserId,
      userId: input.userId,
      newPassword: input.newPassword,
    });
    revalidateUsers();
    return { ok: true };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return { ok: false, error: "No autorizado" };
    }
    if (err instanceof ForbiddenError) {
      return { ok: false, error: "Acceso denegado" };
    }
    return { ok: false, error: mapError(err) };
  }
}
