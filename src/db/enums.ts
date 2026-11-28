/**
 * Enum values as plain tuples. `schema.ts` builds the pgEnums from these, and
 * `src/types` derives the TypeScript unions from them, so the unions stay
 * exact even where Drizzle's inference is not available.
 */

export const USER_ROLES = ["ADMIN", "MANAGER", "CONTACT_MANAGER", "AGENT"] as const;

/**
 * Sales pipeline of a health-plan opportunity. Order matters (kanban/funnel).
 * WON = alta aprobada por la prepaga. Labels are editable per organization
 * (settings key `pipeline_stage_labels`); the codes are fixed.
 */
export const LEAD_STAGES = [
  "NEW",
  "CONTACTED",
  "QUOTED",
  "DOCUMENTATION",
  "SUBMITTED",
  "WON",
  "LOST",
] as const;

export const SCORE_BANDS = ["LOW", "MEDIUM", "HIGH", "HOT"] as const;

export const TIMELINES = ["ASAP", "1_3_MONTHS", "3_6_MONTHS", "EVALUATING"] as const;

/** How the client would pay the plan (drives aportes / derivación). */
export const INCOME_TYPES = [
  "RELACION_DEPENDENCIA",
  "MONOTRIBUTO",
  "AUTONOMO",
  "PARTICULAR",
  "SERVICIO_DOMESTICO",
] as const;

export const FAMILY_RELATIONS = ["TITULAR", "CONYUGE", "HIJO", "OTRO"] as const;

export const LOST_REASONS = [
  "NO_RESPONSE",
  "PRICE",
  "OTHER_BROKER",
  "STAYED_CURRENT",
  "PREEXISTING_CONDITION",
  "REJECTED_BY_PROVIDER",
  "NOT_ELIGIBLE",
  "OUT_OF_AREA",
  "JUST_BROWSING",
  "BAD_DATA",
  "OTHER",
] as const;

export const COMMERCIAL_CLASSIFICATIONS = ["LEAD", "NO_LEAD"] as const;

export const NO_LEAD_REASONS = [
  "SPAM",
  "PROVEEDOR",
  "INTERNO",
  "ADMINISTRATIVO",
  "NUMERO_EQUIVOCADO",
  "SIN_INTENCION_COMERCIAL",
  "YA_ES_CLIENTE",
  "OTRO",
] as const;

export const TRACKING_EVENTS = [
  "page_view",
  "cta_click",
  "whatsapp_click",
  "form_start",
  "form_step",
  "form_submit",
  "lead_created",
  "conversation_started",
  "quote_sent",
  "documentation_requested",
  "submitted_to_provider",
  "sale_won",
  "lead_lost",
] as const;

export const TASK_TYPES = [
  "CALL",
  "WHATSAPP",
  "EMAIL",
  "QUOTE",
  "FOLLOW_UP",
  "DOCUMENTATION",
  "MEETING",
  "OTHER",
] as const;

export const TASK_STATUSES = ["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TASK_SOURCES = ["MANUAL", "AUTOMATION", "AI"] as const;

export const EMAIL_STATUSES = ["SENT", "FAILED", "MOCK"] as const;
