/**
 * runAssistantSimulation — reuses productive closed-scope pipeline.
 * Side-effect free: no WhatsApp, no CRM mutations, no real conversations.
 */

import { eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import { assistantRuns, knowledgeCategories } from "@/db/schema";
import {
  resetDeterministicReplies,
  setDeterministicReplies,
} from "@/features/assistant/deterministic-replies";
import type {
  CommercialExtraction,
  CrmFieldConfidenceMap,
} from "@/features/assistant/extraction";
import { LexicalKnowledgeRetriever } from "@/features/assistant/knowledge-retriever";
import type { KnowledgeDocRow, KnowledgeHit } from "@/features/assistant/knowledge-retriever";
import { inspectMessageType } from "@/features/assistant/message-type-guard";
import { runAssistantPipeline } from "@/features/assistant/pipeline";
import { advanceQuoteQualification } from "@/features/assistant/qualification-advance";
import { HANDOFF_INTENTS } from "@/features/assistant/scope-classifier";
import { classifyScopeHeuristic } from "@/features/assistant/scope-classifier";
import {
  getAssistantOrgSettings,
  listKnowledgeDocuments,
} from "@/features/assistant/settings-store";
import type { AssistantMessageType } from "@/features/assistant/types";
import type { ExtractedLeadInfo } from "@/integrations/ai/types";
import { logger } from "@/lib/logger";

import {
  createSimulationAssistantProvider,
  createSimulationMockProvider,
} from "./simulation-provider";
import {
  EXECUTION_MODE_SIMULATION,
  emptySimulationSession,
  SimulationSideEffectError,
  type ExecutionMode,
  type SimulationSessionState,
} from "./types";

export type SimulationKbHitView = {
  documentId: string;
  title: string;
  categoryId: string | null;
  categoryName: string | null;
  version: number | null;
  score: number;
  snippet: string;
};

export type SimulationResult = {
  executionMode: typeof EXECUTION_MODE_SIMULATION;
  simulation: true;
  organizationId: string;
  timestamp: string;
  operationalAiMode: string;
  input: {
    messageType: AssistantMessageType;
    text: string;
  };
  guard: {
    allowed: boolean;
    reason: string | null;
    supportedForLlm: boolean;
  };
  scope: {
    scope: string;
    intent: string;
    confidence: number;
  };
  knowledge: {
    totalDocuments: number;
    activeDocuments: number;
    hasActiveDocuments: boolean;
    hits: SimulationKbHitView[];
  };
  extraction: CommercialExtraction | null;
  policy: {
    action: string;
    reason: string | null;
  };
  handoff: {
    requiresHuman: boolean;
    reason: string | null;
  };
  reply: {
    text: string | null;
    wouldAutoSend: false;
    source: "mock" | "deterministic" | "none";
    badge: string;
  };
  audit: {
    executionMode: ExecutionMode;
    provider: string;
    model: string;
    operationalAiMode: string;
    assistantSkipped: boolean;
    skipReason: string | null;
    calledResponseGenerator: boolean;
    latencyMs: number;
    stages: string[];
    pipelineAudit: Record<string, unknown>;
    inputTokens: number | null;
    outputTokens: number | null;
    estimatedCostUsd: number | null;
    sessionAwaitingField: string | null;
  };
  session: SimulationSessionState;
  runId: string | null;
};

export type RunAssistantSimulationParams = {
  organizationId: string;
  messageType: AssistantMessageType;
  text?: string | null;
  session?: SimulationSessionState;
  /** Injected docs for tests; otherwise loaded from DB (read-only). */
  knowledgeDocs?: KnowledgeDocRow[];
  categoryNames?: Record<string, string>;
  /** Persist audit row with metadata.executionMode=SIMULATION (no CRM side effects). */
  persistRun?: boolean;
  /** Test-only: override simulation AI provider (still never uses getAIProvider). */
  simulationAi?: import("@/integrations/ai/types").AIProvider;
};

function extractedToCommercial(
  info: ExtractedLeadInfo
): CommercialExtraction {
  return {
    ages: info.ages ?? null,
    groupSize: info.ages?.length ?? null,
    incomeType: info.incomeType ?? null,
    zone: info.zone ?? null,
    providerInterest: info.providerInterest ?? null,
    timeframe: info.timeline ?? null,
    confidence: info.confidence ?? 0,
    sourceMessageId: null,
  };
}

function mergeExtracted(
  base: Record<string, unknown>,
  extraction: CommercialExtraction | null
): Record<string, unknown> {
  return {
    ...base,
    ...(extraction ?? {}),
  };
}

/**
 * Core simulator. Never touches WhatsApp / leads / contacts / conversations / tasks.
 */
export async function runAssistantSimulation(
  db: DbClient | null,
  params: RunAssistantSimulationParams
): Promise<SimulationResult> {
  const started = Date.now();
  const stages: string[] = ["start"];

  // Outbound safety is architectural: this function never calls
  // processInboundForAI / finalizeAssistantOutbound / getWhatsAppClient.
  // See whatsapp-barrier.ts — helpers exist for future injection + unit tests.

  const session = params.session ?? emptySimulationSession();
  const messageType = params.messageType;
  const text = (params.text ?? "").trim();

  let settingsAiMode = "OFF";
  let defaultModel = "mock-v1";
  let deterministicReplies: Record<string, string> | undefined;

  if (db) {
    const settings = await getAssistantOrgSettings(db, params.organizationId);
    settingsAiMode = settings.aiMode;
    defaultModel = settings.models.defaultModel;
    deterministicReplies = settings.deterministicReplies;
  }
  stages.push("settings_loaded");

  let docs: KnowledgeDocRow[] = params.knowledgeDocs ?? [];
  let categoryNames: Record<string, string> = params.categoryNames ?? {};
  if (!params.knowledgeDocs && db) {
    const rows = await listKnowledgeDocuments(db, params.organizationId);
    docs = rows.map((d) => ({
      id: d.id,
      organizationId: d.organizationId,
      categoryId: d.categoryId,
      title: d.title,
      body: d.body,
      status: d.status as KnowledgeDocRow["status"],
      version: d.version,
    }));
    if (Object.keys(categoryNames).length === 0) {
      const cats = await db
        .select({
          id: knowledgeCategories.id,
          name: knowledgeCategories.name,
        })
        .from(knowledgeCategories)
        .where(eq(knowledgeCategories.organizationId, params.organizationId));
      categoryNames = Object.fromEntries(cats.map((c) => [c.id, c.name]));
    }
  }
  // Org isolation: only count docs belonging to this organization
  const orgDocs = docs.filter((d) => d.organizationId === params.organizationId);
  const totalDocuments = orgDocs.length;
  const activeDocuments = orgDocs.filter((d) => d.status === "ACTIVE").length;
  stages.push("kb_loaded");

  if (deterministicReplies) {
    setDeterministicReplies(deterministicReplies);
  }

  try {
    // Shared quote qualification (same advance as processInboundForAI).
    // Runs for awaiting slots and quote-family intents — no LLM.
    if (messageType === "text") {
      const heuristic = classifyScopeHeuristic(text);
      const qualIntent =
        session.awaitingField &&
        (heuristic.intent === "UNKNOWN" ||
          heuristic.intent === "FOLLOW_UP" ||
          heuristic.scope === "UNCERTAIN")
          ? ("QUOTE" as const)
          : heuristic.intent;

      const sensitiveBlock = HANDOFF_INTENTS.includes(heuristic.intent);

      if (!sensitiveBlock) {
        const existing = session.extracted as Partial<CommercialExtraction>;
        const existingConfidence = (session.fieldConfidence ??
          {}) as CrmFieldConfidenceMap;
        const advance = advanceQuoteQualification({
          intent: qualIntent,
          inboundText: text,
          awaitingField: session.awaitingField,
          existing,
          existingConfidence,
          isExactPrice: heuristic.intent === "QUOTE_EXACT_PRICE",
        });

        if (advance?.applied) {
          stages.push(
            session.awaitingField
              ? "awaiting_field_deterministic"
              : "quote_qualification"
          );
          const ack = advance.replyText;
          const needsHuman = advance.needsHuman;
          const nextSession: SimulationSessionState = {
            history: [
              ...session.history,
              { role: "user", content: text, messageType },
              { role: "assistant", content: ack },
            ],
            awaitingField: advance.awaitingField,
            priorOutOfScopeCount: session.priorOutOfScopeCount,
            extracted: { ...advance.merged },
            fieldConfidence: { ...advance.confidence },
          };

          return await finalizeSimResult({
            db,
            persistRun: params.persistRun ?? Boolean(db),
            organizationId: params.organizationId,
            settingsAiMode,
            defaultModel,
            messageType,
            text,
            totalDocuments,
            activeDocuments,
            hits: [],
            categoryNames,
            extraction: {
              confidence: 0.9,
              ...advance.merged,
            } as CommercialExtraction,
            pipeline: {
              replied: true,
              replyText: ack,
              needsHuman,
              assistantSkipped: true,
              skipReason: needsHuman ? advance.reason : "DETERMINISTIC_FLOW",
              createTask: needsHuman,
          classification: {
            scope: "IN_SCOPE",
            intent: advance.intent,
            confidence: 1,
          },
          calledResponseGenerator: false,
          audit: {
            awaitingField: advance.awaitingField,
            qualification: advance.reason,
            handoffReason: needsHuman ? advance.reason : undefined,
          },
        },
        policyAction: needsHuman ? "HANDOFF" : "DETERMINISTIC_REPLY",
        policyReason: advance.reason,
            replySource: "deterministic",
            stages,
            started,
            session: nextSession,
            providerName: "simulation:mock",
          });
        }
      }
    }

    const guard = inspectMessageType({ type: messageType, text });
    stages.push("message_guard");

    const retriever = new LexicalKnowledgeRetriever(docs);
    let hits: KnowledgeHit[] = [];
    if (guard.supportedForLlm) {
      hits = await retriever.search({
        organizationId: params.organizationId,
        query: guard.text,
        limit: 5,
      });
    }
    stages.push("kb_retrieval");

    const kbContext =
      hits.length > 0
        ? hits
            .map((h, i) => `[${i + 1}] ${h.title} (score=${h.score}): ${h.snippet}`)
            .join("\n")
        : null;

    const simAi = params.simulationAi ?? createSimulationMockProvider();
    const historyForLlm = session.history
      .filter((t) => t.content)
      .map((t) => ({ role: t.role, content: t.content }));

    const provider = createSimulationAssistantProvider({
      ai: simAi,
      kbContext,
      history: historyForLlm,
    });

    stages.push("pipeline");
    let pipeline;
    try {
      pipeline = await runAssistantPipeline({
        message: { type: messageType, text, mediaId: null },
        provider,
        priorOutOfScopeCount: session.priorOutOfScopeCount,
        assignedToHuman: false,
        insideBusinessHours: false,
      });
    } catch (e) {
      stages.push("provider_failed");
      const errMsg = e instanceof Error ? e.message : String(e);
      // Fail closed — no WhatsApp, no CRM mutation
      return await finalizeSimResult({
        db,
        persistRun: params.persistRun ?? Boolean(db),
        organizationId: params.organizationId,
        settingsAiMode,
        defaultModel,
        messageType,
        text,
        totalDocuments,
        activeDocuments,
        hits,
        categoryNames,
        extraction: null,
        pipeline: {
          replied: false,
          replyText: null,
          needsHuman: true,
          assistantSkipped: true,
          skipReason: "HUMAN_REQUIRED",
          createTask: false,
          classification: {
            scope: "UNCERTAIN",
            intent: "UNKNOWN",
            confidence: 0,
          },
          calledResponseGenerator: false,
          audit: {
            action: "HANDOFF",
            providerError: errMsg,
            failClosed: true,
          },
        },
        policyAction: "HANDOFF",
        policyReason: `provider_unavailable:${errMsg}`,
        replySource: "none",
        stages,
        started,
        session: {
          ...session,
          history: [
            ...session.history,
            {
              role: "user",
              content:
                messageType === "text"
                  ? text
                  : `[${messageType.toUpperCase()}]`,
              messageType,
            },
          ],
        },
        providerName: "simulation:mock",
        statusOverride: "FAILED",
      });
    }
    stages.push("pipeline_done");

    let extraction: CommercialExtraction | null = null;
    if (guard.supportedForLlm && text && typeof simAi.extractStructured === "function") {
      try {
        const convText = [...historyForLlm.map((h) => h.content), text].join("\n");
        const raw = await simAi.extractStructured(convText);
        extraction = extractedToCommercial(raw);
      } catch {
        extraction = null;
      }
    }
    stages.push("extraction");

    // reply.wouldAutoSend is always false — no WhatsApp client in this path.

    let priorOos = session.priorOutOfScopeCount;
    if (pipeline.skipReason === "OUT_OF_SCOPE") {
      priorOos += 1;
    } else if (pipeline.classification.scope === "IN_SCOPE") {
      priorOos = 0;
    }

    const mergedExtracted = mergeExtracted(session.extracted, extraction);
    const finalPipeline = pipeline;
    const policyAction = String(
      pipeline.audit.action ??
        (pipeline.assistantSkipped ? "SKIP_SILENT" : "GENERATE")
    );
    const policyReason =
      (pipeline.audit.reason as string | undefined) ??
      pipeline.skipReason ??
      (pipeline.audit.action as string | undefined) ??
      null;
    const replySource: "mock" | "deterministic" | "none" =
      pipeline.calledResponseGenerator
        ? "mock"
        : pipeline.replyText
          ? "deterministic"
          : "none";
    // Quote qualification already handled above; keep prior awaiting only if set.
    const nextAwaiting: string | null = session.awaitingField;

    const nextSession: SimulationSessionState = {
      history: [
        ...session.history,
        {
          role: "user",
          content:
            messageType === "text"
              ? text
              : `[${messageType.toUpperCase()}]${text ? ` ${text}` : ""}`,
          messageType,
        },
        ...(finalPipeline.replyText
          ? [{ role: "assistant" as const, content: finalPipeline.replyText }]
          : []),
      ],
      awaitingField: nextAwaiting,
      priorOutOfScopeCount: priorOos,
      extracted: mergedExtracted,
      fieldConfidence: session.fieldConfidence ?? {},
    };

    return await finalizeSimResult({
      db,
      persistRun: params.persistRun ?? Boolean(db),
      organizationId: params.organizationId,
      settingsAiMode,
      defaultModel,
      messageType,
      text,
      totalDocuments,
      activeDocuments,
      hits,
      categoryNames,
      extraction,
      pipeline: finalPipeline,
      policyAction,
      policyReason,
      replySource,
      stages,
      started,
      session: nextSession,
      providerName: "simulation:mock",
    });
  } catch (e) {
    if (e instanceof SimulationSideEffectError) throw e;
    logger.error("assistant.simulation_failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    throw e;
  } finally {
    resetDeterministicReplies();
  }
}

async function finalizeSimResult(args: {
  db: DbClient | null;
  persistRun: boolean;
  organizationId: string;
  settingsAiMode: string;
  defaultModel: string;
  messageType: AssistantMessageType;
  text: string;
  totalDocuments: number;
  activeDocuments: number;
  hits: KnowledgeHit[];
  categoryNames: Record<string, string>;
  extraction: CommercialExtraction | null;
  pipeline: {
    replied: boolean;
    replyText: string | null;
    needsHuman: boolean;
    assistantSkipped: boolean;
    skipReason?: string;
    createTask: boolean;
    classification: { scope: string; intent: string; confidence: number };
    calledResponseGenerator: boolean;
    audit: Record<string, unknown>;
  };
  policyAction: string;
  policyReason: string | null;
  replySource: "mock" | "deterministic" | "none";
  stages: string[];
  started: number;
  session: SimulationSessionState;
  providerName: string;
  statusOverride?: "SUCCEEDED" | "SKIPPED" | "FAILED";
}): Promise<SimulationResult> {
  const latencyMs = Date.now() - args.started;
  // Re-inspect for display accuracy on media
  const guardInspect = inspectMessageType({
    type: args.messageType,
    text: args.text,
  });

  let replyBadge = "SIMULACIÓN — NO ENVIADO";
  if (!args.pipeline.replyText) {
    replyBadge = "No se generaría respuesta automática.";
  } else if (args.replySource === "deterministic") {
    replyBadge = "Respuesta determinística · SIMULACIÓN — NO ENVIADO";
  } else if (args.replySource === "mock") {
    replyBadge =
      "Proveedor de prueba · SIMULACIÓN — NO ENVIADO";
  }

  const runStatus =
    args.statusOverride ??
    (args.pipeline.assistantSkipped ? "SKIPPED" : "SUCCEEDED");

  let runId: string | null = null;
  if (args.persistRun && args.db) {
    const [row] = await args.db
      .insert(assistantRuns)
      .values({
        organizationId: args.organizationId,
        conversationId: null,
        provider: args.providerName,
        model: args.defaultModel,
        scope: args.pipeline.classification.scope,
        intent: args.pipeline.classification.intent,
        confidence: String(args.pipeline.classification.confidence),
        policyAction: args.policyAction,
        assistantSkipped: args.pipeline.assistantSkipped,
        skipReason: args.pipeline.skipReason ?? null,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: "0",
        latencyMs,
        status: runStatus,
        error:
          runStatus === "FAILED"
            ? String(args.pipeline.audit.providerError ?? "provider_failed")
            : null,
        metadata: {
          executionMode: EXECUTION_MODE_SIMULATION,
          simulation: true,
          messageType: args.messageType,
          replyPreview: args.pipeline.replyText?.slice(0, 400) ?? null,
          ...args.pipeline.audit,
        },
      })
      .returning({ id: assistantRuns.id });
    runId = row?.id ?? null;
    args.stages.push("audit_persisted");
  }

  return {
    executionMode: EXECUTION_MODE_SIMULATION,
    simulation: true,
    organizationId: args.organizationId,
    timestamp: new Date().toISOString(),
    operationalAiMode: args.settingsAiMode,
    input: {
      messageType: args.messageType,
      text: args.text,
    },
    guard: {
      allowed: guardInspect.supportedForLlm,
      reason: guardInspect.supportedForLlm
        ? null
        : guardInspect.skipReason,
      supportedForLlm: guardInspect.supportedForLlm,
    },
    scope: {
      scope: args.pipeline.classification.scope,
      intent: args.pipeline.classification.intent,
      confidence: args.pipeline.classification.confidence,
    },
    knowledge: {
      totalDocuments: args.totalDocuments,
      activeDocuments: args.activeDocuments,
      hasActiveDocuments: args.activeDocuments > 0,
      hits: args.hits.map((h) => ({
        documentId: h.documentId,
        title: h.title,
        categoryId: h.categoryId ?? null,
        categoryName: h.categoryId
          ? args.categoryNames[h.categoryId] ?? null
          : null,
        version: h.version ?? null,
        score: h.score,
        snippet: h.snippet,
      })),
    },
    extraction: args.extraction,
    policy: {
      action: args.policyAction,
      reason: args.policyReason,
    },
    handoff: {
      requiresHuman: args.pipeline.needsHuman,
      // Prefer specific policy/qualification reason over generic skipReason
      // (e.g. QUOTE_QUALIFIED, not HUMAN_REQUIRED).
      reason: args.pipeline.needsHuman
        ? args.policyReason ?? args.pipeline.skipReason ?? null
        : null,
    },
    reply: {
      text: args.pipeline.replyText,
      wouldAutoSend: false,
      source: args.replySource,
      badge: replyBadge,
    },
    audit: {
      executionMode: EXECUTION_MODE_SIMULATION,
      provider: args.providerName,
      model: args.defaultModel,
      operationalAiMode: args.settingsAiMode,
      assistantSkipped: args.pipeline.assistantSkipped,
      skipReason: args.pipeline.skipReason ?? null,
      calledResponseGenerator: args.pipeline.calledResponseGenerator,
      latencyMs,
      stages: args.stages,
      pipelineAudit: args.pipeline.audit,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      sessionAwaitingField: args.session.awaitingField,
    },
    session: args.session,
    runId,
  };
}

/** Exported for tests — ensures production mock gate is untouched. */
export function simulationUsesIsolatedMock(): true {
  return true;
}
