import type { LeadStage, TaskPriority, TaskType } from "@/types";

/**
 * Follow-up task created automatically when an opportunity ENTERS a stage.
 * Pure rule table; `services/pipeline.ts` applies it inside the stage-change
 * transaction and skips it when a pending task of the same type exists.
 */
export type StageTaskRule = {
  type: TaskType;
  title: string;
  /** Due this many hours after the change. */
  dueInHours: number;
  priority: TaskPriority;
};

export const STAGE_TASK_RULES: Partial<Record<LeadStage, StageTaskRule>> = {
  QUOTED: { type: "FOLLOW_UP", title: "Seguimiento de la cotización enviada", dueInHours: 48, priority: "MEDIUM" },
  DOCUMENTATION: { type: "DOCUMENTATION", title: "Pedir y revisar la documentación para el alta", dueInHours: 24, priority: "HIGH" },
  SUBMITTED: { type: "FOLLOW_UP", title: "Consultar el estado del alta en la prepaga", dueInHours: 72, priority: "MEDIUM" },
  WON: { type: "EMAIL", title: "Enviar bienvenida y datos de la credencial", dueInHours: 24, priority: "LOW" },
};

export function stageTaskFor(stage: LeadStage, now: Date): (StageTaskRule & { dueAt: Date }) | null {
  const rule = STAGE_TASK_RULES[stage];
  if (!rule) return null;
  return { ...rule, dueAt: new Date(now.getTime() + rule.dueInHours * 3_600_000) };
}
