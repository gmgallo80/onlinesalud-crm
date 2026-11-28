import { NextResponse } from "next/server";

import { db, isDbConfigured } from "@/db";
import { canManageUsers } from "@/lib/auth/policies";
import {
  ForbiddenError,
  UnauthorizedError,
  requireCapabilityOrThrow,
} from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { listUsersForAdmin } from "@/services/users-admin";

export const dynamic = "force-dynamic";

/**
 * ADMIN-only users list. Never includes password_hash.
 */
export async function GET() {
  try {
    const session = await requireCapabilityOrThrow(canManageUsers);
    if (!isDbConfigured()) {
      return NextResponse.json(
        { error: "Base de datos no configurada" },
        { status: 503 }
      );
    }

    const orgId = await getDefaultOrganizationId();
    const users = await listUsersForAdmin(db, orgId, session.role);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        assignedLeadsCount: u.assignedLeadsCount,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: "Acceso denegado" }, { status: 403 });
    }
    return NextResponse.json({ error: "Error al listar usuarios" }, { status: 500 });
  }
}
