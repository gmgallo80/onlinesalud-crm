import { and, eq } from "drizzle-orm";

import type { Database } from "@/db";
import { leads } from "@/db/schema";
import { logActivity } from "@/services/activities";
import type { CommercialClassification, NoLeadReason } from "@/types";

export class LeadClassificationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "REASON_REQUIRED"
      | "INVALID_TRANSITION"
  ) {
    super(message);
    this.name = "LeadClassificationError";
  }
}

/**
 * SQL fragment: only commercial leads (exclude NO_LEAD from KPIs / pipeline).
 */
export function commercialLeadCondition() {
  return eq(leads.commercialClassification, "LEAD");
}

export async function setLeadCommercialClassification(
  db: Database,
  input: {
    orgId: string;
    leadId: string;
    classification: CommercialClassification;
    reason?: NoLeadReason | null;
    comment?: string | null;
    actorUserId: string | null;
  }
): Promise<{
  from: CommercialClassification;
  to: CommercialClassification;
}> {
  const [lead] = await db
    .select({
      id: leads.id,
      commercialClassification: leads.commercialClassification,
      contactId: leads.contactId,
    })
    .from(leads)
    .where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)))
    .limit(1);

  if (!lead) {
    throw new LeadClassificationError("Lead no encontrado", "NOT_FOUND");
  }

  const from = lead.commercialClassification;
  const to = input.classification;

  if (from === to) {
    return { from, to };
  }

  if (to === "NO_LEAD") {
    if (!input.reason) {
      throw new LeadClassificationError(
        "Seleccioná un motivo para marcar No Lead",
        "REASON_REQUIRED"
      );
    }
  }

  const now = new Date();

  if (to === "NO_LEAD") {
    await db
      .update(leads)
      .set({
        commercialClassification: "NO_LEAD",
        noLeadReason: input.reason!,
        noLeadComment: input.comment?.trim() || null,
        commercialClassifiedAt: now,
        commercialClassifiedById: input.actorUserId,
        updatedAt: now,
      })
      .where(eq(leads.id, input.leadId));
  } else {
    await db
      .update(leads)
      .set({
        commercialClassification: "LEAD",
        noLeadReason: null,
        noLeadComment: null,
        commercialClassifiedAt: now,
        commercialClassifiedById: input.actorUserId,
        updatedAt: now,
      })
      .where(eq(leads.id, input.leadId));
  }

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    contactId: lead.contactId,
    actorUserId: input.actorUserId,
    type:
      to === "NO_LEAD"
        ? "lead_marked_no_lead"
        : "lead_restored_as_lead",
    description:
      to === "NO_LEAD"
        ? `Marcado como No Lead (${input.reason})`
        : "Restaurado como Lead comercial",
    metadata: {
      from,
      to,
      reason: input.reason ?? null,
      comment: input.comment?.trim() || null,
    },
  });

  return { from, to };
}
