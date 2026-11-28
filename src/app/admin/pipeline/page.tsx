import { and, eq, gte, or, ne } from "drizzle-orm";
import { GitBranch } from "lucide-react";

import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { contacts, healthPlans, healthProviders, leads, users } from "@/db/schema";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { formatMoneyArs } from "@/lib/money";
import { getStageLabels } from "@/services/stage-labels";
import {
  PipelineBoard,
  type PipelineLeadCard,
} from "@/features/leads/pipeline-board";
import { canViewAllLeads, isAgent } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { leadOwnershipCondition } from "@/services/ownership";
import { ACTIVE_PIPELINE_STAGES, LEAD_STAGE_LABELS, type LeadStage } from "@/types";

/** Won opportunities stay on the board for this many days after their last change. */
const WON_VISIBLE_DAYS = 45;

function emptyByStage(): Record<LeadStage, PipelineLeadCard[]> {
  return ACTIVE_PIPELINE_STAGES.reduce(
    (acc, stage) => {
      acc[stage] = [];
      return acc;
    },
    {} as Record<LeadStage, PipelineLeadCard[]>
  );
}

export default async function PipelinePage() {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);

  let leadsByStage = emptyByStage();
  let total = 0;
  let stageLabels: Record<LeadStage, string> = LEAD_STAGE_LABELS;

  if (isDbConfigured()) {
    try {
      const ownership = leadOwnershipCondition(session.role, dbUserId);
      const conditions = [
        eq(leads.organizationId, orgId),
        eq(leads.commercialClassification, "LEAD"),
        ne(leads.stage, "LOST"),
      ];
      if (ownership) conditions.push(ownership);
      const wonSince = new Date(Date.now() - WON_VISIBLE_DAYS * 86_400_000);
      conditions.push(or(ne(leads.stage, "WON"), gte(leads.updatedAt, wonSince))!);
      stageLabels = await getStageLabels(db, orgId);

      const rows = await db
        .select({
          id: leads.id,
          stage: leads.stage,
          score: leads.score,
          scoreBand: leads.scoreBand,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
          familyGroup: leads.familyGroup,
          zone: leads.zone,
          provider: healthProviders.name,
          plan: healthPlans.name,
          quotedAmount: leads.quotedAmount,
          assigneeName: users.fullName,
        })
        .from(leads)
        .innerJoin(contacts, eq(leads.contactId, contacts.id))
        .leftJoin(healthProviders, eq(leads.quotedProviderId, healthProviders.id))
        .leftJoin(healthPlans, eq(leads.quotedPlanId, healthPlans.id))
        .leftJoin(users, eq(leads.assignedToId, users.id))
        .where(and(...conditions))
        .limit(2000);

      total = rows.length;

      for (const row of rows) {
        const stage = row.stage as LeadStage;
        if (stage === "LOST") continue;
        if (!leadsByStage[stage]) leadsByStage[stage] = [];
        leadsByStage[stage].push({
          id: row.id,
          stage,
          score: row.score,
          scoreBand: row.scoreBand,
          firstName: row.firstName,
          lastName: row.lastName,
          familySummary: summarizeFamilyGroup(row.familyGroup ?? []) || null,
          zone: row.zone,
          quoteLabel: row.provider
            ? [row.provider, row.plan, row.quotedAmount ? formatMoneyArs(row.quotedAmount) : null].filter(Boolean).join(" · ")
            : null,
          assigneeName: row.assigneeName,
        });
      }
    } catch {
      leadsByStage = emptyByStage();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAgent(session.role) ? "Mi Pipeline" : "Pipeline"}
        description={
          isAgent(session.role)
            ? "Embudo de tus oportunidades asignadas."
            : `Vista kanban del embudo comercial. Las altas aprobadas quedan visibles ${WON_VISIBLE_DAYS} días.`
        }
      />

      {total === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="Pipeline vacío"
          description={
            isDbConfigured()
              ? isAgent(session.role)
                ? "Cuando te asignen leads, aparecerán acá."
                : "Los leads activos aparecerán en las columnas del pipeline."
              : "Configure DATABASE_URL para ver el pipeline."
          }
        />
      ) : (
        <PipelineBoard
          leadsByStage={leadsByStage}
          stageLabels={stageLabels}
          showAssignee={canViewAllLeads(session.role)}
        />
      )}
    </div>
  );
}
