/**
 * Productive quote qualification turn — shared advance + CRM persistence.
 * Does not send WhatsApp; caller decides outbound via finalizeAssistantOutbound.
 */

import type { DbClient } from "@/db";
import { assistantRuns, conversations } from "@/db/schema";
import { advanceQuoteQualification } from "@/features/assistant/qualification-advance";
import {
  applyQualificationSoftHandoff,
  applyQualificationToLead,
  loadQualificationState,
  saveQualificationState,
  setConversationAwaitingField,
} from "@/features/assistant/qualification-store";
import {
  classifyScopeHeuristic,
  HANDOFF_INTENTS,
  isQuoteFamilyIntent,
} from "@/features/assistant/scope-classifier";
import { buildHandoffPlan } from "@/features/assistant/handoff";
import type { AssistantIntent } from "@/features/assistant/types";
import { eq } from "drizzle-orm";

export type QualificationTurnResult = {
  handled: true;
  replyText: string;
  awaitingField: string | null;
  needsHuman: boolean;
  reason: string;
  intent: AssistantIntent;
  fields: Record<string, unknown>;
  taskCreated: boolean;
};

export type QualificationTurnSkip = { handled: false };

/**
 * Deterministic quote / slot-fill turn.
 * Returns handled:false when the message should fall through to the LLM pipeline.
 */
export async function processQuoteQualificationTurn(
  db: DbClient,
  params: {
    organizationId: string;
    conversationId: string;
    leadId: string | null;
    inboundText: string;
    awaitingField: string | null;
  }
): Promise<QualificationTurnResult | QualificationTurnSkip> {
  const classification = classifyScopeHeuristic(params.inboundText);

  // Health / legal / negotiation / human request must not be absorbed by qualification.
  if (HANDOFF_INTENTS.includes(classification.intent)) {
    return { handled: false };
  }

  const shouldQualify =
    Boolean(params.awaitingField) || isQuoteFamilyIntent(classification.intent);

  if (!shouldQualify) return { handled: false };

  const qualIntent: AssistantIntent = isQuoteFamilyIntent(classification.intent)
    ? classification.intent
    : "QUOTE";

  const loaded = await loadQualificationState(db, params.conversationId);

  const advance = advanceQuoteQualification({
    intent: qualIntent,
    inboundText: params.inboundText,
    awaitingField: params.awaitingField,
    existing: loaded.fields,
    existingConfidence: loaded.fieldConfidence,
    isExactPrice: classification.intent === "QUOTE_EXACT_PRICE",
  });

  if (!advance?.applied) return { handled: false };

  await saveQualificationState(
    db,
    params.conversationId,
    advance.merged,
    advance.confidence,
    {
      status: advance.needsHuman ? "complete" : "in_progress",
      reason: advance.reason,
      summaryId: loaded.summaryId,
    }
  );

  const leadFieldsUpdated = await applyQualificationToLead(db, {
    organizationId: params.organizationId,
    leadId: params.leadId,
    fields: advance.merged,
  });

  let taskCreated = false;
  if (advance.needsHuman) {
    const handoff = await applyQualificationSoftHandoff(db, {
      organizationId: params.organizationId,
      conversationId: params.conversationId,
      leadId: params.leadId,
      reason: advance.reason,
    });
    taskCreated = handoff.taskCreated;
  } else {
    await setConversationAwaitingField(
      db,
      params.conversationId,
      advance.awaitingField
    );
  }

  await db.insert(assistantRuns).values({
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    assistantSkipped: true,
    skipReason: advance.needsHuman ? advance.reason : "DETERMINISTIC_FLOW",
    policyAction: advance.needsHuman ? "HANDOFF" : "DETERMINISTIC_REPLY",
    status: "SKIPPED",
    intent: advance.intent,
    scope: "IN_SCOPE",
    confidence: "1",
    metadata: {
      qualification: advance.reason,
      awaitingField: advance.awaitingField,
      fields: advance.merged,
      deterministic: true,
      leadFieldsUpdated,
      handoffReason: advance.needsHuman ? advance.reason : undefined,
    },
  });

  return {
    handled: true,
    replyText: advance.replyText,
    awaitingField: advance.awaitingField,
    needsHuman: advance.needsHuman,
    reason: advance.reason,
    intent: advance.intent,
    fields: advance.merged as Record<string, unknown>,
    taskCreated,
  };
}

/**
 * Persist a sensitive handoff (health, legal, negotiation, existing client,
 * human request) without calling the LLM.
 */
export async function processSensitiveHandoffTurn(
  db: DbClient,
  params: {
    organizationId: string;
    conversationId: string;
    leadId: string | null;
    intent: AssistantIntent;
  }
): Promise<{ reason: string }> {
  const reason = HANDOFF_INTENTS.includes(params.intent) ? params.intent : "HUMAN_REQUEST";

  const handoff = buildHandoffPlan({
    reason,
    priority: "HIGH",
    createTask: Boolean(params.leadId),
  });

  await db
    .update(conversations)
    .set({
      needsHuman: true,
      needsHumanReason: handoff.reason,
      needsHumanPriority: handoff.priority,
      autoReplyBlocked: true,
      awaitingField: null,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, params.conversationId));

  await db.insert(assistantRuns).values({
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    assistantSkipped: true,
    skipReason: "HUMAN_REQUIRED",
    policyAction: "HANDOFF",
    status: "SKIPPED",
    intent: params.intent,
    scope: "IN_SCOPE",
    metadata: { reason, deterministic: true },
  });

  return { reason };
}
