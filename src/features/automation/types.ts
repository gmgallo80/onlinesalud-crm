import { LEAD_STAGES, TASK_PRIORITIES, TASK_TYPES } from "@/db/enums";

export const TRIGGER_TYPES = ["LEAD_CREATED", "STAGE_ENTERED", "TAG_ADDED", "IDLE_IN_STAGE"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const ACTION_TYPES = ["CREATE_TASK", "ADD_TAG", "REMOVE_TAG", "SEND_EMAIL", "SEND_WHATSAPP"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  LEAD_CREATED: "Entra una oportunidad nueva",
  STAGE_ENTERED: "La oportunidad pasa a una etapa",
  TAG_ADDED: "Al contacto se le agrega una etiqueta",
  IDLE_IN_STAGE: "La oportunidad lleva días sin movimiento en una etapa",
};

export const ACTION_LABELS: Record<ActionType, string> = {
  CREATE_TASK: "Crear una tarea para el vendedor",
  ADD_TAG: "Agregar una etiqueta al contacto",
  REMOVE_TAG: "Quitar una etiqueta del contacto",
  SEND_EMAIL: "Enviar un email con plantilla",
  SEND_WHATSAPP: "Enviar una plantilla de WhatsApp",
};

type LeadStage = (typeof LEAD_STAGES)[number];
type TaskType = (typeof TASK_TYPES)[number];
type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Optional condition: the rule only runs if the contact has this tag. */
type WithTag = { withTag?: string };

export type TriggerConfig =
  | ({ type: "LEAD_CREATED"; source: string | null } & WithTag)
  | ({ type: "STAGE_ENTERED"; stage: LeadStage } & WithTag)
  | { type: "TAG_ADDED"; tagId: string }
  | ({ type: "IDLE_IN_STAGE"; stage: LeadStage; days: number } & WithTag);

export type ActionConfig =
  | { type: "CREATE_TASK"; taskType: TaskType; title: string; dueInHours: number; priority: TaskPriority }
  | { type: "ADD_TAG"; tagId: string }
  | { type: "REMOVE_TAG"; tagId: string }
  | { type: "SEND_EMAIL"; templateId: string }
  | { type: "SEND_WHATSAPP"; templateKey: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T {
  const s = str(v);
  if (!(list as readonly string[]).includes(s)) throw new Error(`${what} inválido`);
  return s as T;
}

function withTag(raw: Record<string, unknown>): WithTag {
  const id = str(raw.withTag);
  if (!id) return {};
  if (!UUID.test(id)) throw new Error("Etiqueta del contacto inválida");
  return { withTag: id };
}

/** Validates a trigger from the form (strings) or from the stored JSON. */
export function parseTrigger(type: unknown, raw: Record<string, unknown>): TriggerConfig {
  const t = oneOf(type, TRIGGER_TYPES, "Disparador");
  if (t === "LEAD_CREATED") return { type: t, source: str(raw.source) || null, ...withTag(raw) };
  if (t === "STAGE_ENTERED") return { type: t, stage: oneOf(raw.stage, LEAD_STAGES, "Etapa"), ...withTag(raw) };
  if (t === "TAG_ADDED") {
    const tagId = str(raw.tagId);
    if (!UUID.test(tagId)) throw new Error("Elegí la etiqueta");
    return { type: t, tagId };
  }
  const days = Number(raw.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("Días: de 1 a 365");
  return { type: t, stage: oneOf(raw.stage, LEAD_STAGES, "Etapa"), days, ...withTag(raw) };
}

/** The tag the contact must have for the rule to run (none = any contact). */
export function requiredTag(trigger: TriggerConfig): string | null {
  return trigger.type === "TAG_ADDED" ? null : trigger.withTag ?? null;
}

export function parseAction(type: unknown, raw: Record<string, unknown>): ActionConfig {
  const a = oneOf(type, ACTION_TYPES, "Acción");
  if (a === "CREATE_TASK") {
    const title = str(raw.title).slice(0, 160);
    if (!title) throw new Error("Escribí el título de la tarea");
    const hours = Number(raw.dueInHours ?? 24);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 90) throw new Error("Vencimiento: de 0 a 2160 horas");
    return {
      type: a,
      title,
      dueInHours: Math.round(hours),
      taskType: oneOf(raw.taskType || "FOLLOW_UP", TASK_TYPES, "Tipo de tarea"),
      priority: oneOf(raw.priority || "MEDIUM", TASK_PRIORITIES, "Prioridad"),
    };
  }
  if (a === "ADD_TAG" || a === "REMOVE_TAG") {
    const tagId = str(raw.tagId);
    if (!UUID.test(tagId)) throw new Error("Elegí la etiqueta");
    return { type: a, tagId };
  }
  if (a === "SEND_EMAIL") {
    const templateId = str(raw.templateId);
    if (!UUID.test(templateId)) throw new Error("Elegí la plantilla de email");
    return { type: a, templateId };
  }
  const templateKey = str(raw.templateKey);
  if (!/^[a-z0-9_]{2,60}$/i.test(templateKey)) throw new Error("Elegí la plantilla de WhatsApp");
  return { type: a, templateKey };
}

/** Rules whose action is "add tag X" can't be triggered by "tag X added" (no loops). */
export function isSelfLoop(trigger: TriggerConfig, action: ActionConfig): boolean {
  return trigger.type === "TAG_ADDED" && action.type === "ADD_TAG" && trigger.tagId === action.tagId;
}

/** Does this rule fire for the event? */
export function matchesEvent(
  trigger: TriggerConfig,
  event: { type: "LEAD_CREATED"; source: string | null } | { type: "STAGE_ENTERED"; stage: string } | { type: "TAG_ADDED"; tagIds: string[] }
): boolean {
  if (trigger.type !== event.type) return false;
  if (trigger.type === "LEAD_CREATED" && event.type === "LEAD_CREATED") return !trigger.source || trigger.source === event.source;
  if (trigger.type === "STAGE_ENTERED" && event.type === "STAGE_ENTERED") return trigger.stage === event.stage;
  if (trigger.type === "TAG_ADDED" && event.type === "TAG_ADDED") return event.tagIds.includes(trigger.tagId);
  return false;
}

/** Funnel segments a campaign can go back to (recontact). */
export const AUDIENCE_SEGMENTS = ["NO_RESPONSE", "LOST", "ARCHIVED"] as const;
export type AudienceSegment = (typeof AUDIENCE_SEGMENTS)[number];
export const AUDIENCE_SEGMENT_LABELS: Record<AudienceSegment, string> = {
  NO_RESPONSE: "Nunca respondieron",
  LOST: "Perdidos (descartados)",
  ARCHIVED: "Archivados",
};

/**
 * Audience for campaigns: by tags, by funnel segment, or both (a contact must match the tags
 * and be in one of the segments). With segments, contacts with an active opportunity are left out.
 */
export type Audience = { include: string[]; match: "any" | "all"; exclude: string[]; includeArchived: boolean; segments?: AudienceSegment[] };

export function parseAudience(raw: { include?: unknown; match?: unknown; exclude?: unknown; includeArchived?: unknown; segments?: unknown }): Audience {
  const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).map((x) => String(x));
  const ids = (v: unknown) => list(v).filter((x) => UUID.test(x));
  const include = [...new Set(ids(raw.include))].slice(0, 20);
  const segments = [...new Set(list(raw.segments))].filter((x): x is AudienceSegment => (AUDIENCE_SEGMENTS as readonly string[]).includes(x));
  if (!include.length && !segments.length) throw new Error("Elegí al menos una etiqueta o un grupo del embudo");
  const exclude = [...new Set(ids(raw.exclude))].filter((x) => !include.includes(x)).slice(0, 20);
  return {
    include, match: raw.match === "all" ? "all" : "any", exclude,
    includeArchived: raw.includeArchived === true || raw.includeArchived === "on",
    ...(segments.length ? { segments } : {}),
  };
}
