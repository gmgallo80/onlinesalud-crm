import { and, eq, sql } from "drizzle-orm";

import type { Database } from "@/db";
import { activities, contacts, leads, users } from "@/db/schema";
import { normalizeFamilyGroup } from "@/features/leads/family-group";
import {
  NewOpportunityError,
  newOpportunitySchema,
} from "@/features/leads/new-opportunity-validation";
import { canAssignLead } from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";
import { normalizeEmail } from "@/lib/email";
import { logActivity } from "@/services/activities";
import { assertProviderPlan } from "@/services/health-providers";
import { computeLeadScore } from "@/services/scoring";
import type { FamilyMember } from "@/types";

/**
 * Manual opportunity. The actor comes from the session, never from the form.
 * Idempotent per requestId (a double submit returns the same lead). An
 * existing contact (same phone) is reused without overwriting its data.
 */
export async function createManualOpportunity(
  db: Database,
  actor: SessionUser,
  raw: Record<string, unknown>,
  familyGroup: FamilyMember[]
): Promise<string> {
  if (!canAssignLead(actor.role)) throw new NewOpportunityError("No tenés permisos para crear oportunidades.");
  const input = newOpportunitySchema.parse(raw);
  const org = actor.organizationId;
  const family = normalizeFamilyGroup(familyGroup);

  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, actor.id), eq(users.organizationId, org), eq(users.isActive, true)));
    if (!current || !canAssignLead(current.role)) throw new NewOpportunityError("No tenés permisos para crear oportunidades.");

    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.requestId}, 0))`);
    const [previous] = await tx
      .select({ leadId: activities.leadId })
      .from(activities)
      .where(
        and(
          eq(activities.organizationId, org),
          eq(activities.type, "lead_created"),
          sql`${activities.metadata}->>'requestId' = ${input.requestId}`
        )
      )
      .limit(1);
    if (previous?.leadId) return previous.leadId;

    if (input.assigneeId) {
      const [assignee] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, input.assigneeId), eq(users.organizationId, org), eq(users.isActive, true)));
      if (!assignee) throw new NewOpportunityError("El vendedor no está disponible.");
    }
    const providerId = input.interestedProviderId || null;
    await assertProviderPlan(tx, org, providerId, null);

    await tx
      .insert(contacts)
      .values({
        organizationId: org,
        phone: input.phone,
        firstName: input.firstName,
        lastName: input.lastName || null,
        email: normalizeEmail(input.email),
      })
      .onConflictDoNothing({ target: [contacts.organizationId, contacts.phone] });
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.organizationId, org), eq(contacts.phone, input.phone)));

    const score = computeLeadScore({
      familyMembersWithAge: family.filter((m) => m.age != null).length,
      incomeType: input.incomeType || null,
      zone: input.zone,
      hasInterestedProvider: Boolean(providerId),
      hasEmail: Boolean(input.email || contact.email),
    });

    const [lead] = await tx
      .insert(leads)
      .values({
        organizationId: org,
        contactId: contact.id,
        stage: "NEW",
        commercialClassification: "LEAD",
        source: input.source,
        assignedToId: input.assigneeId || null,
        familyGroup: family,
        incomeType: input.incomeType || null,
        zone: input.zone || null,
        interestedProviderId: providerId,
        observations: input.observations || null,
        score: score.score,
        scoreBand: score.band,
        scoreBreakdown: score.breakdown,
      })
      .returning({ id: leads.id });

    await logActivity(tx, {
      organizationId: org,
      contactId: contact.id,
      leadId: lead.id,
      actorUserId: actor.id,
      type: "lead_created",
      description: "Oportunidad creada manualmente",
      metadata: { requestId: input.requestId, source: input.source, assignedToId: input.assigneeId || null },
    });
    return lead.id;
  });
}
