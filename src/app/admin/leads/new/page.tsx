import { randomUUID } from "node:crypto";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { NewOpportunityForm } from "@/features/leads/new-opportunity-form";
import { canAssignLead } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { listProvidersWithPlans } from "@/services/health-providers";
import { listAssignableUsers } from "@/services/ownership";

export default async function NewOpportunityPage() {
  const actor = await requireCapability(canAssignLead);
  if (!isDbConfigured()) return <p>La base de datos no está configurada.</p>;
  const [assignees, providers] = await Promise.all([
    listAssignableUsers(db, actor.organizationId),
    listProvidersWithPlans(db, actor.organizationId, { activeOnly: true }),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Nueva oportunidad" description="Registrá una consulta de plan de salud y su vendedor." />
      <NewOpportunityForm
        requestId={randomUUID()}
        assignees={assignees}
        providers={providers.map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
