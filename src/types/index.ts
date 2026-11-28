import type {
  COMMERCIAL_CLASSIFICATIONS,
  INCOME_TYPES,
  LEAD_STAGES,
  LOST_REASONS,
  SCORE_BANDS,
  TASK_PRIORITIES,
  TASK_SOURCES,
  TASK_STATUSES,
  TASK_TYPES,
  TIMELINES,
  TRACKING_EVENTS,
  USER_ROLES,
} from "@/db/enums";
import type { FamilyMember, FamilyRelation } from "@/db/family";

export type { FamilyMember, FamilyRelation };

// ─── Enum value types ────────────────────────────────────────────────────────

export type LeadStage = (typeof LEAD_STAGES)[number];
export type UserRole = (typeof USER_ROLES)[number];
export type ScoreBand = (typeof SCORE_BANDS)[number];
export type Timeline = (typeof TIMELINES)[number];
export type IncomeType = (typeof INCOME_TYPES)[number];
export type LostReason = (typeof LOST_REASONS)[number];
export type CommercialClassification = (typeof COMMERCIAL_CLASSIFICATIONS)[number];
export type NoLeadReason = (typeof import("@/db/enums").NO_LEAD_REASONS)[number];
export type TrackingEventType = (typeof TRACKING_EVENTS)[number];
export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskSource = (typeof TASK_SOURCES)[number];

export type Currency = "ARS" | "USD";

// ─── Spanish UI labels ───────────────────────────────────────────────────────

/** Default stage labels. Each organization can rename them (Configuración). */
export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  NEW: "Nuevo",
  CONTACTED: "Contactado",
  QUOTED: "Cotizado",
  DOCUMENTATION: "Documentación",
  SUBMITTED: "Enviado a la prepaga",
  WON: "Alta aprobada",
  LOST: "Perdido",
};

export const CONVERSATION_MODE_LABELS: Record<
  "AI_ACTIVE" | "HUMAN_ACTIVE" | "PAUSED",
  string
> = {
  AI_ACTIVE: "IA activa",
  HUMAN_ACTIVE: "Atención humana",
  PAUSED: "Automatización pausada",
};

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrador",
  MANAGER: "Gerente",
  CONTACT_MANAGER: "Manager de Contactos",
  AGENT: "Vendedor",
};


export const SCORE_BAND_LABELS: Record<ScoreBand, string> = {
  LOW: "Bajo",
  MEDIUM: "Medio",
  HIGH: "Alto",
  HOT: "Caliente",
};

export const INCOME_TYPE_LABELS: Record<IncomeType, string> = {
  RELACION_DEPENDENCIA: "Relación de dependencia (derivación de aportes)",
  MONOTRIBUTO: "Monotributo",
  AUTONOMO: "Autónomo",
  PARTICULAR: "Particular / voluntario",
  SERVICIO_DOMESTICO: "Personal de casas particulares",
};

export const INCOME_TYPES_LIST = Object.keys(INCOME_TYPE_LABELS) as IncomeType[];

export function isIncomeType(value: unknown): value is IncomeType {
  return typeof value === "string" && Object.hasOwn(INCOME_TYPE_LABELS, value);
}

export const FAMILY_RELATION_LABELS: Record<FamilyRelation, string> = {
  TITULAR: "Titular",
  CONYUGE: "Cónyuge / pareja",
  HIJO: "Hijo/a",
  OTRO: "Otro familiar",
};

export const TIMELINE_LABELS: Record<Timeline, string> = {
  ASAP: "Lo antes posible",
  "1_3_MONTHS": "En 1–3 meses",
  "3_6_MONTHS": "En 3–6 meses",
  EVALUATING: "Evaluando opciones",
};

export const LOST_REASON_LABELS: Record<LostReason, string> = {
  NO_RESPONSE: "Sin respuesta",
  PRICE: "Precio / cuota",
  OTHER_BROKER: "Contrató con otro asesor",
  STAYED_CURRENT: "Se queda con su cobertura actual",
  PREEXISTING_CONDITION: "Preexistencia no aceptada",
  REJECTED_BY_PROVIDER: "Rechazado por la prepaga",
  NOT_ELIGIBLE: "No cumple requisitos",
  OUT_OF_AREA: "Fuera de zona de cobertura",
  JUST_BROWSING: "Solo consultaba",
  BAD_DATA: "Datos incorrectos",
  OTHER: "Otro",
};

export const COMMERCIAL_CLASSIFICATION_LABELS: Record<
  CommercialClassification,
  string
> = {
  LEAD: "Lead",
  NO_LEAD: "No Lead",
};

export const NO_LEAD_REASON_LABELS: Record<NoLeadReason, string> = {
  SPAM: "Spam",
  PROVEEDOR: "Proveedor",
  INTERNO: "Interno",
  ADMINISTRATIVO: "Administrativo",
  NUMERO_EQUIVOCADO: "Número equivocado",
  SIN_INTENCION_COMERCIAL: "Sin intención comercial",
  YA_ES_CLIENTE: "Ya es cliente (consulta de servicio)",
  OTRO: "Otro",
};

export const NO_LEAD_REASONS = Object.keys(
  NO_LEAD_REASON_LABELS
) as NoLeadReason[];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  CALL: "Llamada",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  QUOTE: "Cotización",
  FOLLOW_UP: "Seguimiento",
  DOCUMENTATION: "Documentación",
  MEETING: "Reunión",
  OTHER: "Otro",
};

/** UI “Normal” maps to MEDIUM in DB */
export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: "Baja",
  MEDIUM: "Normal",
  HIGH: "Alta",
  URGENT: "Urgente",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  PENDING: "Pendiente",
  IN_PROGRESS: "En curso",
  COMPLETED: "Completada",
  CANCELLED: "Cancelada",
};

export const TASK_SOURCE_LABELS: Record<TaskSource, string> = {
  MANUAL: "Manual",
  AUTOMATION: "Automática",
  AI: "IA",
};

export const TRACKING_EVENT_LABELS: Record<TrackingEventType, string> = {
  page_view: "Vista de página",
  cta_click: "Click en CTA",
  whatsapp_click: "Click en WhatsApp",
  form_start: "Inicio de formulario",
  form_step: "Paso de formulario",
  form_submit: "Envío de formulario",
  lead_created: "Lead creado",
  conversation_started: "Conversación iniciada",
  quote_sent: "Cotización enviada",
  documentation_requested: "Documentación pedida",
  submitted_to_provider: "Enviado a la prepaga",
  sale_won: "Alta aprobada",
  lead_lost: "Lead perdido",
};

/** Ordered pipeline stages for kanban / funnel display */
export const PIPELINE_STAGES: LeadStage[] = [
  "NEW",
  "CONTACTED",
  "QUOTED",
  "DOCUMENTATION",
  "SUBMITTED",
  "WON",
  "LOST",
];

export const ACTIVE_PIPELINE_STAGES: LeadStage[] = PIPELINE_STAGES.filter(
  (s) => s !== "LOST"
);
