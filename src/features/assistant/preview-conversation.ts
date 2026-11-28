import { z } from "zod";

export const PREVIEW_DAILY_LIMIT = 50;
export const PREVIEW_MAX_TURNS = 10;
const historySchema = z.array(z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(12000),
}).strict()).max((PREVIEW_MAX_TURNS - 1) * 2).superRefine((messages, ctx) => {
  if (messages.length % 2 || messages.some((m, i) => m.role !== (i % 2 ? "assistant" : "user")))
    ctx.addIssue({ code: "custom", message: "Historial inválido." });
  if (messages.reduce((sum, m) => sum + m.content.length, 0) > 40000)
    ctx.addIssue({ code: "custom", message: "La conversación es demasiado larga." });
});
export type PreviewMessage = { role: "user" | "assistant"; content: string };
export function parsePreviewHistory(input: unknown): PreviewMessage[] {
  return historySchema.parse(input ?? []);
}
