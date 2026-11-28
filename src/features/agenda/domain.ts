import { z } from "zod";

import { APP_TIME_ZONE, zonedParts } from "@/lib/datetime";

export const APPOINTMENT_TYPES = ["MEETING", "CALL", "VIDEO_CALL"] as const;
export const APPOINTMENT_STATUSES = ["PROPOSED", "CONFIRMED", "DONE", "CANCELLED", "NO_SHOW"] as const;
export const SYNC_STATUSES = ["LOCAL_ONLY", "PENDING", "SYNCED", "ERROR", "NEEDS_RECONNECT", "UNSUPPORTED"] as const;

export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const TYPE_LABELS: Record<AppointmentType, string> = {
  MEETING: "Reunión",
  CALL: "Llamada",
  VIDEO_CALL: "Videollamada",
};

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  PROPOSED: "Propuesta",
  CONFIRMED: "Confirmada",
  DONE: "Realizada",
  CANCELLED: "Cancelada",
  NO_SHOW: "Ausente",
};

export const SYNC_LABELS: Record<SyncStatus, string> = {
  LOCAL_ONLY: "Solo CRM",
  PENDING: "Pendiente de sincronización",
  SYNCED: "Sincronizado",
  ERROR: "Error de sincronización",
  NEEDS_RECONNECT: "Requiere reconexión",
  UNSUPPORTED: "Cambio no compatible en Google",
};

export const MAX_DURATION_MINUTES = 12 * 60;

/** Allowed manual transitions. Google can only ever move CONFIRMED → CANCELLED. */
const NEXT: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  PROPOSED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["DONE", "NO_SHOW", "CANCELLED"],
  DONE: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export function allowedTransitions(status: AppointmentStatus, startsAt: Date, now: Date): AppointmentStatus[] {
  return NEXT[status].filter((s) => (s === "DONE" || s === "NO_SHOW" ? startsAt.getTime() <= now.getTime() : true));
}

export function isClosed(status: AppointmentStatus): boolean {
  return status === "DONE" || status === "NO_SHOW" || status === "CANCELLED";
}

/** Statuses whose appointment belongs in the responsible's Google calendar. */
export function belongsInCalendar(status: AppointmentStatus): boolean {
  return status === "CONFIRMED" || status === "DONE" || status === "NO_SHOW";
}

// ── Time zone ────────────────────────────────────────────────────────────────

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Wall-clock date + time in `timeZone` → UTC instant. Null if not a real date. */
export function zonedToUtc(date: string, time: string, timeZone: string = APP_TIME_ZONE): Date | null {
  const d = DATE_RE.exec(date);
  const t = TIME_RE.exec(time);
  if (!d || !t) return null;
  const [y, m, day, h, mi] = [+d[1], +d[2], +d[3], +t[1], +t[2]];
  const asUtc = Date.UTC(y, m - 1, day, h, mi);
  const check = new Date(asUtc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) return null;
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(guess, timeZone)!;
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    guess += asUtc - shown;
  }
  return new Date(guess);
}

/** UTC instant → { date: "YYYY-MM-DD", time: "HH:mm" } in `timeZone`. */
export function utcToZoned(value: Date, timeZone: string = APP_TIME_ZONE): { date: string; time: string } {
  const p = zonedParts(value, timeZone)!;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function zonedToday(now: Date, timeZone: string = APP_TIME_ZONE): string {
  return utcToZoned(now, timeZone).date;
}

/** Calendar arithmetic on "YYYY-MM-DD" strings (no time zone involved). */
export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const r = new Date(Date.UTC(y, m - 1, d + days));
  return r.toISOString().slice(0, 10);
}

export function weekdayIso(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value) && zonedToUtc(value, "12:00") !== null;
}

// ── Input ────────────────────────────────────────────────────────────────────

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional());
const optionalUuid = z.preprocess(blankToUndefined, z.string().uuid().optional());

/** Sent by the edit form when the actor keeps a link they are not allowed to see. */
export const KEEP_LINK = "__keep__";
const linkUuid = z.preprocess(blankToUndefined, z.union([z.literal(KEEP_LINK), z.string().uuid()]).optional());

export const appointmentFields = z.object({
  type: z.enum(APPOINTMENT_TYPES, { message: "Elegí un tipo de cita." }),
  title: z.string().trim().min(1, "Indicá un título.").max(160, "El título admite hasta 160 caracteres."),
  date: z.string().regex(DATE_RE, "Indicá la fecha."),
  startTime: z.string().regex(TIME_RE, "Indicá la hora de inicio."),
  endTime: z.string().regex(TIME_RE, "Indicá la hora de fin."),
  location: optionalText(300),
  notes: optionalText(4000),
  assignedToId: optionalUuid,
  contactId: linkUuid,
  leadId: linkUuid,
  taskId: linkUuid,
});

export const createAppointmentInput = appointmentFields.extend({ requestId: z.string().uuid() });
export const updateAppointmentInput = appointmentFields.extend({ version: z.coerce.number().int().min(1) });

export type AppointmentFields = z.infer<typeof appointmentFields>;

export type TimeRange = { startsAt: Date; endsAt: Date };

export function resolveTimeRange(
  input: Pick<AppointmentFields, "date" | "startTime" | "endTime">,
  timeZone: string = APP_TIME_ZONE
): { ok: true; range: TimeRange } | { ok: false; error: string } {
  const startsAt = zonedToUtc(input.date, input.startTime, timeZone);
  const endsAt = zonedToUtc(input.date, input.endTime, timeZone);
  if (!startsAt || !endsAt) return { ok: false, error: "La fecha no es válida." };
  const year = +input.date.slice(0, 4);
  if (year < 2000 || year > 2100) return { ok: false, error: "La fecha no es válida." };
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (minutes <= 0) return { ok: false, error: "La hora de fin debe ser posterior a la de inicio." };
  if (minutes > MAX_DURATION_MINUTES) return { ok: false, error: "La cita no puede durar más de 12 horas." };
  return { ok: true, range: { startsAt, endsAt } };
}

export const outcomeInput = z.object({
  version: z.coerce.number().int().min(1),
  outcome: z.string().trim().min(1, "Describí el resultado.").max(2000),
  nextStep: optionalText(1000),
});

export const statusInput = z.object({
  version: z.coerce.number().int().min(1),
  status: z.enum(APPOINTMENT_STATUSES),
});

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Revisá los datos de la cita.";
}
