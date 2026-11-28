import { UsersRound } from "lucide-react";

import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { UsersManager } from "@/features/users/users-manager";
import { canManageUsers } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { listUsersForAdmin, type SafeUserRow } from "@/services/users-admin";

export default async function UsersPage() {
  const session = await requireCapability(canManageUsers);
  const orgId = await getDefaultOrganizationId();

  let users: SafeUserRow[] = [];

  if (isDbConfigured()) {
    try {
      users = await listUsersForAdmin(db, orgId, session.role);
    } catch {
      users = [];
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipo"
        description="Administrá usuarios, roles y acceso al CRM."
      />

      {!isDbConfigured() ? (
        <EmptyState
          icon={UsersRound}
          title="Base de datos no configurada"
          description="Configure DATABASE_URL para gestionar el equipo."
        />
      ) : (
        <UsersManager initialUsers={users} />
      )}
    </div>
  );
}
