import { and, eq, inArray } from "drizzle-orm";
import { attributions, leads, pipelineHistory, tasks } from "@/db/schema";
import { stageTaskFor } from "@/features/leads/stage-automations";
import type { Database } from "@/db";
import type { LeadStage, LostReason } from "@/types";
import { logActivity } from "./activities";
import { cancelSaleForLead, ensureSaleForLead } from "./sales";
import { recordEvent } from "./tracking";
import type { TrackingEventType } from "@/types";
import { formatDateKey } from "@/lib/datetime";

function todayInBuenosAires(now: Date): string {
  return formatDateKey(now);
}

export interface TransitionLeadStageInput {
  leadId: string;
  orgId: string;
  toStage: LeadStage;
  userId?: string | null;
  lostReason?: LostReason | null;
  lostComment?: string | null;
  /** Fecha de alta (YYYY-MM-DD) when moving to WON; defaults to today. */
  enrollmentDate?: string | null;
}

export interface TransitionLeadStageResult {
  leadId: string;
  fromStage: LeadStage | null;
  toStage: LeadStage;
}

const STAGE_TRACKING_EVENTS: Partial<Record<LeadStage, TrackingEventType>> = {
  QUOTED: "quote_sent",
  DOCUMENTATION: "documentation_requested",
  SUBMITTED: "submitted_to_provider",
  WON: "sale_won",
  LOST: "lead_lost",
};

/**
 * Moves a lead to a new pipeline stage, recording history, activity, and tracking.
 * Requires lostReason when transitioning to LOST.
 */
export async function transitionLeadStage(
  db: Database,
  input: TransitionLeadStageInput
): Promise<TransitionLeadStageResult> {
  if (input.toStage === "LOST" && !input.lostReason) {
    throw new Error("Indicá el motivo de pérdida");
  }
  if (input.enrollmentDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.enrollmentDate)) {
    throw new Error("Fecha de alta inválida");
  }

  const lead = await db.query.leads.findFirst({
    where: and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)),
  });

  if (!lead) {
    throw new Error("Lead no encontrado");
  }

  const fromStage = lead.stage;

  if (fromStage === input.toStage) {
    return { leadId: lead.id, fromStage, toStage: input.toStage };
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.insert(pipelineHistory).values({
      organizationId: input.orgId,
      leadId: input.leadId,
      fromStage,
      toStage: input.toStage,
      changedById: input.userId ?? null,
      comment:
        input.toStage === "LOST"
          ? input.lostComment?.trim() || null
          : null,
    });

    await tx
      .update(leads)
      .set({
        stage: input.toStage,
        lostReason: input.toStage === "LOST" ? input.lostReason ?? null : null,
        lostComment:
          input.toStage === "LOST" ? input.lostComment?.trim() || null : null,
        // First time the opportunity reaches each milestone; never overwritten.
        ...(input.toStage === "QUOTED" && !lead.quotedAt ? { quotedAt: now } : {}),
        ...(input.toStage === "SUBMITTED" && !lead.submittedAt ? { submittedAt: now } : {}),
        ...(input.toStage === "WON" && (input.enrollmentDate || !lead.enrollmentDate)
          ? { enrollmentDate: input.enrollmentDate || todayInBuenosAires(now) }
          : {}),
        updatedAt: now,
      })
      .where(eq(leads.id, input.leadId));

    if (input.toStage === "WON") {
      await ensureSaleForLead(tx, { orgId: input.orgId, leadId: input.leadId, actorUserId: input.userId ?? null });
    } else if (fromStage === "WON") {
      await cancelSaleForLead(tx, input.orgId, input.leadId);
    }

    await logActivity(tx, {
      organizationId: input.orgId,
      leadId: input.leadId,
      actorUserId: input.userId ?? null,
      type: "stage_changed",
      description: `Etapa cambiada de ${fromStage ?? "—"} a ${input.toStage}`,
      metadata: {
        fromStage,
        toStage: input.toStage,
        lostReason: input.lostReason ?? null,
      },
    });

    // Stage automation: one follow-up task per stage entry, never duplicated
    // while a pending task of the same type exists for this opportunity.
    const auto = stageTaskFor(input.toStage, now);
    if (auto) {
      const [pending] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.leadId, input.leadId),
            eq(tasks.type, auto.type),
            inArray(tasks.status, ["PENDING", "IN_PROGRESS"])
          )
        )
        .limit(1);
      if (!pending) {
        await tx.insert(tasks).values({
          organizationId: input.orgId,
          leadId: input.leadId,
          assignedToId: lead.assignedToId ?? input.userId ?? null,
          type: auto.type,
          status: "PENDING",
          priority: auto.priority,
          source: "AUTOMATION",
          title: auto.title,
          dueAt: auto.dueAt,
        });
      }
    }

    const trackingType = STAGE_TRACKING_EVENTS[input.toStage];
    if (trackingType) {
      const attribution = await tx.query.attributions.findFirst({
        where: eq(attributions.leadId, input.leadId),
      });

      if (attribution?.sessionId && attribution?.visitorId) {
        await recordEvent(tx, {
          organizationId: input.orgId,
          sessionId: attribution.sessionId,
          visitorId: attribution.visitorId,
          eventType: trackingType,
          leadId: input.leadId,
          payload: {
            fromStage,
            toStage: input.toStage,
            lostReason: input.lostReason ?? null,
          },
        });
      }
    }
  });

  const { runAutomations } = await import("./automation");
  await runAutomations(db, input.orgId, { type: "STAGE_ENTERED", leadId: input.leadId, stage: input.toStage });

  return {
    leadId: input.leadId,
    fromStage,
    toStage: input.toStage,
  };
}
