"use server";
import { db, isDbConfigured } from "@/db";
import { requireAuth } from "@/lib/auth/require-auth";
import { canManageAssistant } from "@/lib/auth/policies";
import { env } from "@/lib/env";
import { OpenAIProvider } from "@/integrations/ai/openai-provider";
import { KnowledgeContextError } from "./knowledge-context";
import { KnowledgePreviewError, runKnowledgePreview } from "./knowledge-preview";
export async function previewKnowledgeAction(input: {
    text: string;
    acknowledged: boolean;
    history?: unknown;
}) {
    const actor = await requireAuth();
    if (!canManageAssistant(actor.role))
        return { ok: false as const, error: "Sin permiso." };
    if (!isDbConfigured())
        return { ok: false as const, error: "Base de datos no configurada." };
    if (process.env.AI_KB_PREVIEW_ENABLED !== "true" || !env.OPENAI_API_KEY)
        return { ok: false as const, error: "Falta habilitar la prueba y configurar la clave de OpenAI en el servidor." };
    if (input?.acknowledged !== true || typeof input.text !== "string")
        return { ok: false as const, error: "Confirmá el uso del modelo real para esta prueba." };
    try {
        const result = await runKnowledgePreview(db, actor, input.text, new OpenAIProvider(env.OPENAI_API_KEY, env.AI_MODEL), env.AI_MODEL, { history: input.history });
        return { ok: true as const, result };
    }
    catch (error) {
        return { ok: false as const, error: error instanceof KnowledgeContextError || error instanceof KnowledgePreviewError ? error.message : "No se pudo completar la prueba." };
    }
}
