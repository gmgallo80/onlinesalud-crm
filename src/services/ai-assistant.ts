import { and, eq, desc } from "drizzle-orm";
import type { DbClient } from "@/db";
import {
  conversations,
  leads,
  messages,
  settings,
  tasks,
  assistantRuns,
  assistantSuggestions,
} from "@/db/schema";
import {
  DEFAULT_DETERMINISTIC_REPLIES,
  runAssistantPipeline,
  TextOnlyAssistantProvider,
  shouldAutoSendWhatsApp,
  shouldCreateSuggestion,
  canSkipLlmForAwaitingField,
  parseShortAnswer,
  buildHandoffPlan,
  handoffPriorityFromSkipReason,
  setDeterministicReplies,
  classifyScopeHeuristic,
  type AssistantMessageType,
} from "@/features/assistant";
import { resolveDeterministicReply } from "@/features/assistant/deterministic-replies";
import { HANDOFF_INTENTS } from "@/features/assistant/scope-classifier";
import { buildKnowledgeContext, KnowledgeContextError } from "@/features/assistant/knowledge-context";
import { getAssistantOrgSettings, listKnowledgeDocuments } from "@/features/assistant/settings-store";
import { isAssistantTestRecipient } from "@/features/assistant/org-settings";
import {
  aggregateAssistantCosts,
  isBudgetHardLimitReached,
} from "@/features/assistant/pricing";
import {
  processSensitiveHandoffTurn,
  processQuoteQualificationTurn,
} from "@/features/assistant/qualification-runtime";
import {
  assertAIProviderAvailable,
  getAIProvider,
  AIProviderUnavailableError,
  resolveAIProvider,
} from "@/integrations/ai";
import { AI_SYSTEM_PROMPT } from "@/integrations/ai/system-prompt";
import { getWhatsAppClient } from "@/integrations/whatsapp";
import { logger } from "@/lib/logger";
import { normalizePhone } from "@/lib/phone";
import { logActivity } from "./activities";
import { automaticTaskAssigneeForLead } from "./tasks";

type BusinessHours = {
  timezone?: string;
  days?: Record<string, { start: string; end: string } | null>;
};

type AISettings = {
  enabled?: boolean;
  outsideHoursMode?: "AI_AUTO" | "AI_ASSIST" | "HUMAN";
  insideHoursMode?: "AI_AUTO" | "AI_ASSIST" | "HUMAN";
};

function parseHHMM(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function isWithinBusinessHours(
  hours: BusinessHours,
  now = new Date()
): boolean {
  const tz = hours.timezone ?? "America/Argentina/Buenos_Aires";
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");

  const map: Record<string, string> = {
    Sun: "sun",
    Mon: "mon",
    Tue: "tue",
    Wed: "wed",
    Thu: "thu",
    Fri: "fri",
    Sat: "sat",
  };
  const key = map[weekday] ?? "mon";
  const day = hours.days?.[key];
  if (!day) return false;

  const mins = hour * 60 + minute;
  return mins >= parseHHMM(day.start) && mins < parseHHMM(day.end);
}

async function getOrgSettings(db: DbClient, organizationId: string) {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.organizationId, organizationId));

  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    businessHours: (map.business_hours ?? {
      timezone: "America/Argentina/Buenos_Aires",
      days: {
        mon: { start: "09:00", end: "18:00" },
        tue: { start: "09:00", end: "18:00" },
        wed: { start: "09:00", end: "18:00" },
        thu: { start: "09:00", end: "18:00" },
        fri: { start: "09:00", end: "18:00" },
        sat: null,
        sun: null,
      },
    }) as BusinessHours,
    ai: (map.ai ?? {
      enabled: true,
      outsideHoursMode: "AI_AUTO",
      insideHoursMode: "AI_ASSIST",
    }) as AISettings,
  };
}

export async function shouldAIAutoReply(
  db: DbClient,
  organizationId: string,
  conversationMode: string
): Promise<boolean> {
  if (conversationMode !== "AI_ACTIVE") return false;

  const { businessHours, ai } = await getOrgSettings(db, organizationId);
  if (ai.enabled === false) return false;

  const inside = isWithinBusinessHours(businessHours);
  const mode = inside
    ? (ai.insideHoursMode ?? "AI_ASSIST")
    : (ai.outsideHoursMode ?? "AI_AUTO");

  if (mode === "HUMAN") return false;
  if (mode === "AI_AUTO") return true;
  // AI_ASSIST: auto-reply outside business hours
  return !inside;
}

async function countRecentOutOfScopeReplies(
  db: DbClient,
  conversationId: string
): Promise<number> {
  const recent = await db
    .select({ body: messages.body, metadata: messages.metadata })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.senderType, "AI")
      )
    )
    .orderBy(desc(messages.createdAt))
    .limit(10);

  let count = 0;
  for (const row of recent) {
    const meta = (row.metadata ?? {}) as { skipReason?: string };
    if (
      meta.skipReason === "OUT_OF_SCOPE" ||
      row.body === DEFAULT_DETERMINISTIC_REPLIES.outOfScope
    ) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

export async function processInboundForAI(
  db: DbClient,
  params: {
    organizationId: string;
    conversationId: string;
    contactId: string;
    leadId: string | null;
    inboundText: string;
    messageType?: AssistantMessageType;
    mediaId?: string | null;
  }
): Promise<{ replied: boolean }> {
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, params.conversationId))
    .limit(1);

  if (!conversation) return { replied: false };

  // Hard block after handoff / human takeover
  if (conversation.autoReplyBlocked || conversation.mode === "HUMAN_ACTIVE") {
    return { replied: false };
  }

  const messageType: AssistantMessageType = params.messageType ?? "text";
  const assistantSettings = await getAssistantOrgSettings(
    db,
    params.organizationId
  );
  if (assistantSettings.aiMode === "TEST_ONLY") {
    const contact = await db.query.contacts.findFirst({
      where: (c, { and: a, eq: e }) => a(e(c.id, params.contactId), e(c.organizationId, params.organizationId)),
    });
    // Before deterministic qualification, provider calls, tasks or suggestions.
    if (!isAssistantTestRecipient(assistantSettings, contact?.phone)) return { replied: false };
  }
  if (assistantSettings.deterministicReplies) {
    setDeterministicReplies(assistantSettings.deterministicReplies);
  }

  const inside = isWithinBusinessHours(assistantSettings.businessHours);
  // Explicit AI_ACTIVE trial conversations may retain an assigned advisor.
  // HUMAN_ACTIVE / autoReplyBlocked were already checked above and still win.
  const assignedToHuman = assistantSettings.aiMode !== "TEST_ONLY" && Boolean(conversation.assignedToId);

  // Deterministic sensitive / quote paths before OFF gate and before LLM.
  // These persist CRM state without requiring a generative provider.
  if (messageType === "text") {
    const heuristic = classifyScopeHeuristic(params.inboundText);

    if (HANDOFF_INTENTS.includes(heuristic.intent)) {
      const { reason } = await processSensitiveHandoffTurn(db, {
        organizationId: params.organizationId,
        conversationId: params.conversationId,
        leadId: params.leadId,
        intent: heuristic.intent,
      });
      await logActivity(db, {
        organizationId: params.organizationId,
        leadId: params.leadId,
        contactId: params.contactId,
        type: "needs_human",
        description: reason,
        metadata: { intent: heuristic.intent, deterministic: true },
      });
      // OFF / SUGGESTIONS: never invent a sensitive reply; no auto-send.
      if (assistantSettings.aiMode === "OFF") {
        return { replied: false };
      }
      const handoffReply = resolveDeterministicReply(
        heuristic.intent === "SENSITIVE_HEALTH"
          ? "handoffHealth"
          : heuristic.intent === "EXISTING_CLIENT"
            ? "handoffExistingClient"
            : "handoffGeneric"
      );
      return await finalizeAssistantOutbound(db, {
        params,
        conversation,
        assistantSettings,
        inside,
        replyText: handoffReply,
        pipeline: {
          replied: true,
          replyText: handoffReply,
          needsHuman: true,
          assistantSkipped: true,
          skipReason: "HUMAN_REQUIRED",
          createTask: false,
          classification: {
            scope: "IN_SCOPE",
            intent: heuristic.intent,
            confidence: heuristic.confidence,
          },
          calledResponseGenerator: false,
          audit: { reason, deterministic: true },
        },
      });
    }

    const qual = await processQuoteQualificationTurn(db, {
      organizationId: params.organizationId,
      conversationId: params.conversationId,
      leadId: params.leadId,
      inboundText: params.inboundText,
      awaitingField: conversation.awaitingField,
    });

    if (qual.handled) {
      if (qual.needsHuman) {
        await logActivity(db, {
          organizationId: params.organizationId,
          leadId: params.leadId,
          contactId: params.contactId,
          type: "needs_human",
          description: qual.reason,
          metadata: {
            qualification: qual.reason,
            taskCreated: qual.taskCreated,
          },
        });
      }

      // AI_MODE=OFF: persist state only — no WhatsApp, no suggestions.
      if (assistantSettings.aiMode === "OFF") {
        return { replied: false };
      }

      return await finalizeAssistantOutbound(db, {
        params,
        conversation,
        assistantSettings,
        inside,
        replyText: qual.replyText,
        pipeline: {
          replied: true,
          replyText: qual.replyText,
          needsHuman: qual.needsHuman,
          assistantSkipped: true,
          skipReason: qual.needsHuman ? "HUMAN_REQUIRED" : "DETERMINISTIC_FLOW",
          createTask: false,
          classification: {
            scope: "IN_SCOPE",
            intent: qual.intent,
            confidence: 1,
          },
          calledResponseGenerator: false,
          audit: {
            qualification: qual.reason,
            awaitingField: qual.awaitingField,
            fields: qual.fields,
          },
        },
      });
    }
  }

  // FAIL CLOSED: OFF blocks every automatic text reply (LLM, mock, awaiting-field ack).
  // Inbound message was already persisted by WhatsApp handler before this call.
  // Valuation / sensitive paths above already returned when handled.
  if (assistantSettings.aiMode === "OFF" && messageType === "text") {
    await db.insert(assistantRuns).values({
      organizationId: params.organizationId,
      conversationId: params.conversationId,
      assistantSkipped: true,
      skipReason: "DETERMINISTIC_FLOW",
      policyAction: "SKIP_SILENT",
      status: "SKIPPED",
      metadata: { aiMode: "OFF", failClosed: true },
    });
    return { replied: false };
  }

  // Budget fail-safe (month to date)
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const monthRuns = await db
    .select({
      model: assistantRuns.model,
      estimatedCostUsd: assistantRuns.estimatedCostUsd,
      assistantSkipped: assistantRuns.assistantSkipped,
      createdAt: assistantRuns.createdAt,
      metadata: assistantRuns.metadata,
    })
    .from(assistantRuns)
    .where(eq(assistantRuns.organizationId, params.organizationId));
  const monthCost = aggregateAssistantCosts(
    monthRuns.map((r) => ({
      model: r.model,
      estimatedCostUsd: r.estimatedCostUsd,
      assistantSkipped: r.assistantSkipped,
      createdAt: r.createdAt,
      metadata: r.metadata,
    })),
    { from: monthStart, to: new Date() }
  );
  if (
    isBudgetHardLimitReached(
      monthCost.totalCostUsd,
      assistantSettings.budget.monthlyAiBudgetUsd,
      assistantSettings.budget.hardLimitEnabled
    )
  ) {
    const handoff = buildHandoffPlan({
      reason: "Presupuesto mensual de IA alcanzado",
      priority: "HIGH",
    });
    await db
      .update(conversations)
      .set({
        needsHuman: true,
        needsHumanReason: handoff.reason,
        needsHumanPriority: handoff.priority,
        autoReplyBlocked: true,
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
      metadata: { budgetHardLimit: true },
    });
    return { replied: false };
  }

  // Legacy short-answer path retained only as unreachable fallback when
  // awaiting_field is set but qualification advance declined (should be rare).
  if (
    messageType === "text" &&
    canSkipLlmForAwaitingField(conversation.awaitingField, params.inboundText)
  ) {
    const parsed = parseShortAnswer(
      conversation.awaitingField,
      params.inboundText
    );
    if (parsed.matched) {
      await db
        .update(conversations)
        .set({ awaitingField: null, updatedAt: new Date() })
        .where(eq(conversations.id, params.conversationId));
      await db.insert(assistantRuns).values({
        organizationId: params.organizationId,
        conversationId: params.conversationId,
        assistantSkipped: true,
        skipReason: "DETERMINISTIC_FLOW",
        policyAction: "DETERMINISTIC_REPLY",
        status: "SKIPPED",
        intent: `awaiting_${parsed.field}`,
        metadata: { value: parsed.value },
      });
      const ack = "Gracias, tomamos el dato. ¿Querés agregar algo más?";
      return await finalizeAssistantOutbound(db, {
        params,
        conversation,
        assistantSettings,
        inside,
        replyText: ack,
        pipeline: {
          replied: true,
          replyText: ack,
          needsHuman: false,
          assistantSkipped: true,
          skipReason: "DETERMINISTIC_FLOW",
          createTask: false,
          classification: {
            scope: "IN_SCOPE",
            intent: "FOLLOW_UP",
            confidence: 1,
          },
          calledResponseGenerator: false,
          audit: { awaitingField: parsed.field, value: parsed.value },
        },
      });
    }
  }

  const { ai } = await getOrgSettings(db, params.organizationId);
  const priorOutOfScopeCount = await countRecentOutOfScopeReplies(
    db,
    params.conversationId
  );

  const providerResolution = resolveAIProvider();

  let pipeline;
  try {
    pipeline = await runAssistantPipeline({
      message: {
        type: messageType,
        text: params.inboundText,
        mediaId: params.mediaId,
      },
      provider: new TextOnlyAssistantProvider(async ({ text }) => {
        // Generative path only reached for in-scope text after guards.
        // Fail closed: never silently use mock when provider is unavailable.
        const provider = getAIProvider();
        assertAIProviderAvailable(provider);

        const history = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, params.conversationId))
          .orderBy(desc(messages.createdAt), desc(messages.id))
          .limit(20);
        history.reverse();
        // Relevance query: the current message plus the last customer turns.
        const recentCustomerText = history
          .filter((m) => m.direction === "INBOUND" && m.body)
          .slice(-3)
          .map((m) => m.body)
          .join(" ");
        const knowledge = buildKnowledgeContext(
          await listKnowledgeDocuments(db, params.organizationId),
          params.organizationId,
          { query: `${text} ${recentCustomerText}` }
        );

        const result = await provider.chat({
          messages: [
            { role: "system", content: AI_SYSTEM_PROMPT + "\n\n" + knowledge.prompt },
            ...history
              .filter((m) => m.body)
              .map((m) => ({
                role:
                  m.senderType === "CONTACT"
                    ? ("user" as const)
                    : ("assistant" as const),
                content: m.body!,
              })),
            ...(history.some(
              (m) => m.senderType === "CONTACT" && m.body === text
            )
              ? []
              : [{ role: "user" as const, content: text }]),
          ],
          temperature: 0.4,
          maxTokens: 2048,
        });
        return { content: result.content };
      }),
      priorOutOfScopeCount,
      assignedToHuman,
      insideBusinessHours: inside,
    });
  } catch (e) {
    if (e instanceof KnowledgeContextError) e = new AIProviderUnavailableError("knowledge_unavailable");
    if (e instanceof AIProviderUnavailableError) {
      logger.error("assistant.provider_unavailable", {
        conversationId: params.conversationId,
        reason: e.reason,
      });
      const handoff = buildHandoffPlan({
        reason: `Proveedor IA no disponible (${e.reason})`,
        priority: "HIGH",
      });
      await db
        .update(conversations)
        .set({
          needsHuman: true,
          needsHumanReason: handoff.reason,
          needsHumanPriority: handoff.priority,
          autoReplyBlocked: true,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, params.conversationId));
      await db.insert(assistantRuns).values({
        organizationId: params.organizationId,
        conversationId: params.conversationId,
        provider: providerResolution.provider.name,
        model: assistantSettings.models.defaultModel,
        assistantSkipped: true,
        skipReason: "HUMAN_REQUIRED",
        policyAction: "HANDOFF",
        status: "FAILED",
        error: e.message,
        metadata: {
          failClosed: true,
          providerReason: e.reason,
          resolution: providerResolution.reason,
        },
      });
      await logActivity(db, {
        organizationId: params.organizationId,
        leadId: params.leadId,
        contactId: params.contactId,
        type: "needs_human",
        description: handoff.reason,
        metadata: { providerUnavailable: true, reason: e.reason },
      });
      return { replied: false };
    }
    throw e;
  }

  logger.info("assistant.pipeline", {
    conversationId: params.conversationId,
    messageType,
    aiMode: assistantSettings.aiMode,
    assistantSkipped: pipeline.assistantSkipped,
    skipReason: pipeline.skipReason ?? null,
    calledResponseGenerator: pipeline.calledResponseGenerator,
    scope: pipeline.classification.scope,
    intent: pipeline.classification.intent,
  });

  await db.insert(assistantRuns).values({
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    provider: providerResolution.provider.name,
    model: assistantSettings.models.defaultModel,
    scope: pipeline.classification.scope,
    intent: pipeline.classification.intent,
    confidence: String(pipeline.classification.confidence),
    policyAction: pipeline.audit.action as string | undefined,
    assistantSkipped: pipeline.assistantSkipped,
    skipReason: pipeline.skipReason ?? null,
    status: pipeline.assistantSkipped ? "SKIPPED" : "SUCCEEDED",
    metadata: pipeline.audit,
  });

  if (pipeline.needsHuman || detectNeedsHuman(params.inboundText)) {
    const reason =
      pipeline.skipReason ??
      (detectNeedsHuman(params.inboundText)
        ? "Solicitud de atención humana"
        : "Requiere revisión humana");
    const priority = handoffPriorityFromSkipReason(pipeline.skipReason);
    await db
      .update(conversations)
      .set({
        needsHuman: true,
        needsHumanReason: reason,
        needsHumanPriority: priority,
        autoReplyBlocked: true,
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, params.conversationId));

    await logActivity(db, {
      organizationId: params.organizationId,
      leadId: params.leadId,
      contactId: params.contactId,
      type: "needs_human",
      description: reason,
      metadata: { ...pipeline.audit, priority },
    });
  }

  if (pipeline.createTask && params.leadId) {
    try {
      await db.insert(tasks).values({
        organizationId: params.organizationId,
        leadId: params.leadId,
        assignedToId: await automaticTaskAssigneeForLead(
          db,
          params.organizationId,
          params.leadId
        ),
        type: "WHATSAPP",
        status: "PENDING",
        priority: handoffPriorityFromSkipReason(pipeline.skipReason),
        source: "AI",
        title: "Requiere revisión humana",
        notes:
          pipeline.skipReason ??
          "El asistente derivó esta consulta a un asesor",
        dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
    } catch (e) {
      logger.warn("assistant.task_create_failed", { error: String(e) });
    }
  }

  return finalizeAssistantOutbound(db, {
    params,
    conversation,
    assistantSettings,
    inside,
    replyText: pipeline.replyText,
    pipeline,
    legacyAiEnabled: ai.enabled !== false,
  });
}

async function finalizeAssistantOutbound(
  db: DbClient,
  args: {
    params: {
      organizationId: string;
      conversationId: string;
      contactId: string;
      leadId: string | null;
      inboundText: string;
      messageType?: AssistantMessageType;
      mediaId?: string | null;
    };
    conversation: { id: string; mode: string };
    assistantSettings: Awaited<ReturnType<typeof getAssistantOrgSettings>>;
    inside: boolean;
    replyText: string | null;
    pipeline: {
      replied: boolean;
      replyText: string | null;
      needsHuman: boolean;
      assistantSkipped: boolean;
      skipReason?: string;
      createTask: boolean;
      classification: {
        scope: string;
        intent: string;
        confidence: number;
      };
      calledResponseGenerator: boolean;
      audit: Record<string, unknown>;
    };
    legacyAiEnabled?: boolean;
  }
): Promise<{ replied: boolean }> {
  const {
    params,
    conversation,
    assistantSettings,
    inside,
    pipeline,
    legacyAiEnabled = true,
  } = args;
  let reply = args.replyText;

  // Defense in depth — OFF never auto-sends (mock or live).
  if (assistantSettings.aiMode === "OFF") {
    return { replied: false };
  }

  const testContact = assistantSettings.aiMode === "TEST_ONLY" ? await db.query.contacts.findFirst({
    where: (c, { and: a, eq: e }) => a(e(c.id, params.contactId), e(c.organizationId, params.organizationId)),
  }) : null;
  const testRecipient = isAssistantTestRecipient(assistantSettings, testContact?.phone);
  const allowedLegacy = testRecipient ? (await getOrgSettings(db, params.organizationId)).ai.enabled !== false : await shouldAIAutoReply(
    db,
    params.organizationId,
    conversation.mode
  );

  if (!pipeline.replied || !reply) {
    return { replied: false };
  }

  if (!legacyAiEnabled) {
    return { replied: false };
  }

  const autoSend =
    allowedLegacy &&
    shouldAutoSendWhatsApp(assistantSettings.aiMode, inside, testRecipient) &&
    !pipeline.needsHuman;

  const createSuggestion =
    shouldCreateSuggestion(assistantSettings.aiMode, inside) ||
    (assistantSettings.aiMode === "SUGGESTIONS" && pipeline.replied);

  if (createSuggestion && reply) {
    try {
      await db.insert(assistantSuggestions).values({
        organizationId: params.organizationId,
        conversationId: params.conversationId,
        suggestedBody: reply,
        status: "PENDING",
      });
    } catch (e) {
      logger.warn("assistant.suggestion_failed", { error: String(e) });
    }
  }

  // Deterministic media replies may still auto-send outside hours when mode allows
  const allowDeterministicSend =
    pipeline.assistantSkipped &&
    pipeline.skipReason?.startsWith("UNSUPPORTED_") &&
    shouldAutoSendWhatsApp(assistantSettings.aiMode, inside, testRecipient);

  if (!autoSend && !allowDeterministicSend) {
    return { replied: false };
  }

  const [fresh] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, params.conversationId))
    .limit(1);
  if (!fresh || fresh.mode !== "AI_ACTIVE" || fresh.autoReplyBlocked) {
    return { replied: false };
  }

  if (
    pipeline.calledResponseGenerator &&
    aiReplyLooksLikeForbiddenPrice(reply)
  ) {
    reply =
      "Gracias por la consulta. El valor depende de las edades, del tipo de ingreso y del plan: un asesor de Opciones de Salud te va a preparar una cotización personalizada.";
    await db
      .update(conversations)
      .set({
        needsHuman: true,
        needsHumanReason: "Respuesta bloqueada por política de precios",
        needsHumanPriority: "HIGH",
        autoReplyBlocked: true,
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, params.conversationId));
  }

  const contactRow = await db.query.contacts.findFirst({
    where: (c, { eq: e }) => e(c.id, params.contactId),
  });

  if (!contactRow?.phone) {
    logger.warn("ai.no_phone", { contactId: params.contactId });
    return { replied: false };
  }

  // Re-read immediately before sending: disabling the test or changing its number
  // while generation is running must stop this response.
  const currentSettings = await getAssistantOrgSettings(db, params.organizationId);
  if (currentSettings.aiMode !== assistantSettings.aiMode
    || !shouldAutoSendWhatsApp(currentSettings.aiMode, isWithinBusinessHours(currentSettings.businessHours),
      isAssistantTestRecipient(currentSettings, contactRow.phone))) return { replied: false };

  const wa = getWhatsAppClient();
  const sendResult = await wa.sendText({
    to: normalizePhone(contactRow.phone),
    body: reply,
  });

  const provider = getAIProvider();
  await db.insert(messages).values({
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    direction: "OUTBOUND",
    senderType: "AI",
    body: reply,
    waMessageId: sendResult.messageId || null,
    status: sendResult.status === "failed" ? "FAILED" : "SENT",
    metadata: {
      provider: provider.name,
      assistantSkipped: pipeline.assistantSkipped,
      skipReason: pipeline.skipReason ?? null,
      calledResponseGenerator: pipeline.calledResponseGenerator,
      scope: pipeline.classification.scope,
      intent: pipeline.classification.intent,
      aiMode: assistantSettings.aiMode,
    },
  });

  await db
    .update(conversations)
    .set({
      lastMessageAt: new Date(),
      lastMessagePreview: reply.slice(0, 120),
      needsHuman: pipeline.needsHuman || fresh.needsHuman,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, params.conversationId));

  await logActivity(db, {
    organizationId: params.organizationId,
    leadId: params.leadId,
    contactId: params.contactId,
    type: "ai_responded",
    description: reply.slice(0, 200),
    metadata: {
      assistantSkipped: pipeline.assistantSkipped,
      skipReason: pipeline.skipReason ?? null,
    },
  });

  return { replied: true };
}

export async function takeConversationHuman(
  db: DbClient,
  conversationId: string,
  userId: string
) {
  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
  });

  await db
    .update(conversations)
    .set({
      mode: "HUMAN_ACTIVE",
      assignedToId: userId,
      needsHuman: false,
      needsHumanReason: null,
      needsHumanPriority: null,
      autoReplyBlocked: true,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));

  // Lead is ACL source of truth: if unassigned, claim for taker
  if (conversation?.leadId) {
    const lead = await db.query.leads.findFirst({
      where: eq(leads.id, conversation.leadId),
      columns: { id: true, assignedToId: true },
    });
    if (lead && !lead.assignedToId) {
      await db
        .update(leads)
        .set({ assignedToId: userId, updatedAt: new Date() })
        .where(eq(leads.id, lead.id));
    }
  }

  await logActivity(db, {
    organizationId: conversation?.organizationId ?? "",
    leadId: conversation?.leadId ?? null,
    contactId: conversation?.contactId,
    actorUserId: userId,
    type: "human_takeover",
    description: "Conversación tomada por humano",
  });
}

export async function returnConversationToAI(
  db: DbClient,
  conversationId: string,
  actorUserId?: string | null
) {
  const conversation = await db.query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
  });

  await db
    .update(conversations)
    .set({
      mode: "AI_ACTIVE",
      needsHuman: false,
      needsHumanReason: null,
      needsHumanPriority: null,
      autoReplyBlocked: false,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));

  await logActivity(db, {
    organizationId: conversation?.organizationId ?? "",
    leadId: conversation?.leadId ?? null,
    contactId: conversation?.contactId,
    actorUserId: actorUserId ?? null,
    type: "ai_activated",
    description: "IA reactivada en la conversación",
  });
}

/** Keyword/heuristic handoff — no model required.
 * Quote interest ("cotizar", "cuánto sale") is NOT an immediate handoff —
 * that is handled by classifier/policy + qualification flow.
 */
export function detectNeedsHuman(text: string): boolean {
  const t = text.toLowerCase();
  const triggers = [
    "hablar con una persona",
    "hablar con alguien",
    "quiero un asesor",
    "quiero hablar con",
    "asesor humano",
    "reclamo",
    "abogado",
    "legal",
    "superintendencia",
    "carta documento",
    "preexistencia",
    "embarazada",
    "tratamiento",
    "descuento",
    "ya soy socio",
    "ya soy afiliado",
    "dar de baja",
  ];
  return triggers.some((k) => t.includes(k));
}

/**
 * Guard: AI reply must not state a plan price, a discount or a coverage
 * promise as fact (prices change monthly and depend on ages and aportes).
 */
export function aiReplyLooksLikeForbiddenPrice(reply: string): boolean {
  const t = reply.toLowerCase();
  const patterns = [
    /\$\s?\d/,
    /\d{2,3}[.,]?\d{3}\s*(pesos|ars)/,
    /(cuesta|sale|vale|cuota\s+(es|de))\s+(aproximadamente\s+)?\$?\s?\d/,
    /\d+\s*%\s*(de\s+)?(descuento|bonificaci)/,
    /(te\s+)?(garantizo|garantizamos)\s+(la\s+)?(cobertura|aprobaci|alta)/,
    /cubre\s+(tu|la)\s+preexistencia/,
  ];
  return patterns.some((p) => p.test(t));
}
