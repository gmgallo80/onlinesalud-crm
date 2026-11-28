import { and, eq, gte, sql } from "drizzle-orm";
import type { DbClient } from "@/db";
import { aiModelPricing, assistantRuns, users } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/types";
import { canManageAssistant } from "@/lib/auth/policies";
import type { AIProvider } from "@/integrations/ai/types";
import { AI_SYSTEM_PROMPT } from "@/integrations/ai/system-prompt";
import { buildKnowledgeContext } from "./knowledge-context";
import { getAssistantOrgSettings, listKnowledgeDocuments } from "./settings-store";
import { aggregateAssistantCosts, estimateCostUsd, findActivePricing } from "./pricing";
import { previewFailure, type PreviewStage } from "./preview-diagnostics";
import { logger } from "@/lib/logger";
import { parsePreviewHistory, PREVIEW_DAILY_LIMIT } from "./preview-conversation";
export class KnowledgePreviewError extends Error {
}
export const KNOWLEDGE_PREVIEW_MODE = "KNOWLEDGE_PREVIEW";
/** Manual evaluation only. No CRM writes or outbound adapters. */
export async function runKnowledgePreview(db: DbClient, actor: SessionUser, text: string, ai: AIProvider, model: string, options: { history?: unknown } = {}) {
    if (!canManageAssistant(actor.role))
        throw new KnowledgePreviewError("Sin permiso.");
    if (!text.trim() || text.length > 4000)
        throw new KnowledgePreviewError("Ingresá una consulta de hasta 4000 caracteres.");
    let history;
    try { history = parsePreviewHistory(options.history); }
    catch { throw new KnowledgePreviewError("El historial no es válido o llegó a su límite. Iniciá una nueva conversación."); }
    const conversationText = history.map(m => m.content).join("\n") + text;
    const [user] = await db.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.id, actor.id), eq(users.organizationId, actor.organizationId), eq(users.isActive, true)));
    if (!user || !canManageAssistant(user.role))
        throw new KnowledgePreviewError("Usuario no disponible o sin permiso.");
    const settings = await getAssistantOrgSettings(db, actor.organizationId);
    if (settings.aiMode !== "OFF")
        throw new KnowledgePreviewError("Esta prueba requiere que el asistente permanezca en OFF.");
    const knowledge = buildKnowledgeContext(await listKnowledgeDocuments(db, actor.organizationId), actor.organizationId, { query: [...history.map(m => m.content), text].join(" ") });
    const prompt = AI_SYSTEM_PROMPT + "\n\n" + knowledge.prompt + "\nPRUEBA INTERNA: respondé como lo harías al cliente. No tenés herramientas para guardar datos, derivar ni enviar cotizaciones. No afirmes haber realizado acciones. Esta prueba no evalúa automatizaciones ni el flujo operativo.";
    const pricingRows = await db.select().from(aiModelPricing).where(and(eq(aiModelPricing.provider, ai.name), eq(aiModelPricing.model, model)));
    const pricing = findActivePricing(pricingRows.map(row => ({ ...row, inputUsdPer1M: Number(row.inputUsdPer1M), outputUsdPer1M: Number(row.outputUsdPer1M), cachedInputUsdPer1M: row.cachedInputUsdPer1M == null ? null : Number(row.cachedInputUsdPer1M) })), ai.name, model);
    if (!pricing || !Number.isFinite(pricing.inputUsdPer1M) || !Number.isFinite(pricing.outputUsdPer1M) || pricing.inputUsdPer1M < 0 || pricing.outputUsdPer1M < 0)
        throw new KnowledgePreviewError("Falta una tarifa válida para el modelo de prueba.");
    // UTF-8 bytes plus framing allowance conservatively bound input tokens.
    const reservedCost = estimateCostUsd(pricing, { inputTokens: Buffer.byteLength(prompt + conversationText, "utf8") + 2048, outputTokens: 2048 })!;
    const metadata = { executionMode: KNOWLEDGE_PREVIEW_MODE, actorId: actor.id, documents: knowledge.documents, responseSource: "MODEL", sendsMessages: false, costStatus: "reserved" };
    // Reserve before calling the provider. Concurrent requests and failures count too.
    const run = await db.transaction(async (tx) => {
        await tx.execute(sql `select pg_advisory_xact_lock(hashtext(${`kb-preview:${actor.organizationId}`}))`);
        const rows = await tx.select({ id: assistantRuns.id }).from(assistantRuns).where(and(eq(assistantRuns.organizationId, actor.organizationId), gte(assistantRuns.createdAt, new Date(Date.now() - 86400000)), sql `${assistantRuns.metadata}->>'executionMode' = ${KNOWLEDGE_PREVIEW_MODE}`));
        if (rows.length >= PREVIEW_DAILY_LIMIT)
            throw new KnowledgePreviewError(`Se alcanzaron los ${PREVIEW_DAILY_LIMIT} mensajes permitidos en las últimas 24 horas. Nueva conversación no reinicia este límite.`);
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const monthRuns = await tx.select().from(assistantRuns).where(and(eq(assistantRuns.organizationId, actor.organizationId), gte(assistantRuns.createdAt, monthStart)));
        const spent = aggregateAssistantCosts(monthRuns, { from: monthStart, to: now }).totalCostUsd;
        if (settings.budget.hardLimitEnabled && spent + reservedCost > settings.budget.monthlyAiBudgetUsd)
            throw new KnowledgePreviewError("El presupuesto mensual disponible no alcanza para esta prueba.");
        const [saved] = await tx.insert(assistantRuns).values({ organizationId: actor.organizationId, provider: ai.name, model, status: "RUNNING", estimatedCostUsd: String(reservedCost), metadata }).returning({ id: assistantRuns.id });
        return saved;
    });
    const started = Date.now();
    let stage: PreviewStage = "GENERATE_REPLY";
    try {
        const result = await ai.chat({
            messages: [
                { role: "system", content: prompt },
                ...history,
                { role: "user", content: text.trim() },
            ], maxTokens: 2048
        });
        if (!result.content.trim())
            throw new Error("Empty reply");
        const hasUsage = result.usage?.promptTokens != null && result.usage?.completionTokens != null;
        const inputTokens = hasUsage ? result.usage!.promptTokens! : undefined;
        const outputTokens = hasUsage ? result.usage!.completionTokens! : undefined;
        const cost = hasUsage ? estimateCostUsd(pricing, { inputTokens, outputTokens })! : reservedCost;
        stage = "SAVE_RESULT";
        await db.update(assistantRuns).set({ status: "SUCCEEDED", model: result.model, inputTokens, outputTokens, estimatedCostUsd: String(cost), metadata: { ...metadata, costStatus: hasUsage ? "estimated" : "reserved" }, latencyMs: Date.now() - started }).where(eq(assistantRuns.id, run.id));
        return { text: result.content, model: result.model, documents: knowledge.documents, runId: run.id };
    }
    catch (error) {
        const failure = previewFailure(error, stage);
        const diagnostic = { runId: run.id, stage, code: failure.code, httpStatus: "httpStatus" in failure ? failure.httpStatus : undefined };
        logger.error("assistant.preview_failed", diagnostic);
        try {
            await db.update(assistantRuns).set({ status: "FAILED", error: failure.code, metadata: { ...metadata, failureStage: stage }, latencyMs: Date.now() - started }).where(eq(assistantRuns.id, run.id));
        } catch {
            logger.error("assistant.preview_audit_failed", { runId: run.id, stage });
        }
        throw new KnowledgePreviewError(`${failure.message} No se enviaron mensajes. Código: ${failure.code}. Referencia: ${run.id.slice(0, 8)}.`);
    }
}
