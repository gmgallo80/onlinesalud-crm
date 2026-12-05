import { and, desc, eq, ilike, isNull, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { contacts, healthPlans, healthProviders, leads, users } from "@/db/schema";
import { canViewAllLeads } from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";
import { leadOwnershipCondition } from "@/services/ownership";
import { LEAD_STAGE_LABELS, type LeadStage } from "@/types";

export const LEADS_LIST_LIMIT = 100;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_MATCH_ID = "00000000-0000-0000-0000-000000000000";

export type LeadsListFilters = {
  estado?: string;
  /** Quoted provider id; unknown values are ignored. */
  prepaga?: string;
  fuente?: string;
  responsable?: string;
};

/** True when any filter that `listLeadsForViewer` applies for this role is set. */
export function hasActiveLeadsFilters(
  filters: LeadsListFilters | undefined,
  role: SessionUser["role"]
): boolean {
  if (!filters) return false;
  return (
    isLeadStageFilter(filters.estado) ||
    (typeof filters.prepaga === "string" && UUID_RE.test(filters.prepaga)) ||
    Boolean(filters.fuente?.trim()) ||
    (canViewAllLeads(role) && Boolean(filters.responsable) && filters.responsable !== "all")
  );
}

function isLeadStageFilter(estado: string | undefined): estado is LeadStage {
  return typeof estado === "string" && Object.hasOwn(LEAD_STAGE_LABELS, estado);
}

/**
 * `/admin/leads` rows. Commercial leads only (NO_LEAD contacts live in the
 * inbox). AGENT: only leads assigned to their own users.id; never unassigned.
 * The assignee filter is ignored for AGENT.
 */
export async function listLeadsForViewer(
  db: Database,
  input: {
    orgId: string;
    role: SessionUser["role"];
    dbUserId: string | null;
    filters?: LeadsListFilters;
  }
) {
  const filters = input.filters ?? {};
  const conditions: SQL[] = [
    eq(leads.organizationId, input.orgId),
    eq(leads.commercialClassification, "LEAD"),
    isNull(leads.archivedAt),
  ];

  const ownership = leadOwnershipCondition(input.role, input.dbUserId);
  if (ownership) conditions.push(ownership);

  if (isLeadStageFilter(filters.estado)) {
    conditions.push(eq(leads.stage, filters.estado));
  }
  if (filters.prepaga && UUID_RE.test(filters.prepaga)) {
    conditions.push(eq(leads.quotedProviderId, filters.prepaga));
  }
  if (filters.fuente?.trim()) {
    conditions.push(ilike(leads.source, `%${filters.fuente.trim()}%`));
  }
  if (
    canViewAllLeads(input.role) &&
    filters.responsable &&
    filters.responsable !== "all"
  ) {
    conditions.push(
      filters.responsable === "unassigned"
        ? isNull(leads.assignedToId)
        : eq(
            leads.assignedToId,
            UUID_RE.test(filters.responsable) ? filters.responsable : NO_MATCH_ID
          )
    );
  }

  return db
    .select({
      id: leads.id,
      stage: leads.stage,
      score: leads.score,
      scoreBand: leads.scoreBand,
      source: leads.source,
      createdAt: leads.createdAt,
      assignedToId: leads.assignedToId,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      phone: contacts.phone,
      zone: leads.zone,
      familyGroup: leads.familyGroup,
      incomeType: leads.incomeType,
      quotedProvider: healthProviders.name,
      quotedPlan: healthPlans.name,
      quotedAmount: leads.quotedAmount,
      assigneeName: users.fullName,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .leftJoin(healthProviders, eq(leads.quotedProviderId, healthProviders.id))
    .leftJoin(healthPlans, eq(leads.quotedPlanId, healthPlans.id))
    .leftJoin(users, eq(leads.assignedToId, users.id))
    .where(and(...conditions))
    .orderBy(desc(leads.createdAt))
    .limit(LEADS_LIST_LIMIT);
}

export type LeadsListRow = Awaited<ReturnType<typeof listLeadsForViewer>>[number];
