import type { IncomeType } from "@/types";

/** Normalized lead from an external source (Zapier, Elegimejor, Datex, Meta…). */
export type InboundLead = {
  firstName: string | null;
  lastName: string | null;
  phone: string;
  email: string | null;
  ages: number[];
  incomeType: IncomeType | null;
  zone: string | null;
  provider: string | null;
  comments: string | null;
  externalId: string | null;
};

function pick(body: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = body[k];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 500);
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
}

const INCOME_ALIASES: [RegExp, IncomeType][] = [
  [/depend|derivaci|aporte|empleado|relaci/i, "RELACION_DEPENDENCIA"],
  [/monotrib/i, "MONOTRIBUTO"],
  [/aut[oó]nom/i, "AUTONOMO"],
  [/dom[eé]stic/i, "SERVICIO_DOMESTICO"],
  [/particular|voluntari|privad/i, "PARTICULAR"],
];

export function parseIncomeType(value: string | null): IncomeType | null {
  if (!value) return null;
  const upper = value.toUpperCase();
  if (["RELACION_DEPENDENCIA", "MONOTRIBUTO", "AUTONOMO", "PARTICULAR", "SERVICIO_DOMESTICO"].includes(upper)) return upper as IncomeType;
  return INCOME_ALIASES.find(([re]) => re.test(value))?.[1] ?? null;
}

function parseAges(body: Record<string, unknown>): number[] {
  const raw = body.ages ?? body.edades ?? body.integrantes;
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") list = raw.split(/[,;\s]+/);
  const single = pick(body, ["age", "edad", "edad_titular"]);
  if (!list.length && single) list = [single];
  const spouse = pick(body, ["spouseAge", "edad_conyuge"]);
  if (spouse && list.length === 1) list.push(spouse);
  return list
    .map((v) => Number(String(v).trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 110)
    .slice(0, 12);
}

/** Accepts English or Spanish field names. Throws when there is no phone. */
export function parseInboundLead(input: unknown): InboundLead {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Cuerpo inválido");
  const body = input as Record<string, unknown>;
  const phone = pick(body, ["phone", "telefono", "teléfono", "celular", "whatsapp", "phone_number"]);
  if (!phone || phone.replace(/\D/g, "").length < 8) throw new Error("Teléfono requerido");
  let firstName = pick(body, ["firstName", "first_name", "nombre"]);
  let lastName = pick(body, ["lastName", "last_name", "apellido"]);
  const full = pick(body, ["name", "full_name", "nombre_completo", "fullName"]);
  if (!firstName && full) {
    const parts = full.split(/\s+/);
    firstName = parts.shift() ?? null;
    lastName = lastName ?? (parts.join(" ") || null);
  }
  const email = pick(body, ["email", "mail", "correo"]);
  return {
    firstName: firstName?.slice(0, 80) ?? null,
    lastName: lastName?.slice(0, 80) ?? null,
    phone,
    email: email && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email) ? email.toLowerCase() : null,
    ages: parseAges(body),
    incomeType: parseIncomeType(pick(body, ["incomeType", "situacion", "situación", "condicion_laboral", "tipo_ingreso"])),
    zone: pick(body, ["zone", "zona", "residencia", "provincia", "localidad", "ciudad"])?.slice(0, 120) ?? null,
    provider: pick(body, ["provider", "prepaga"])?.slice(0, 80) ?? null,
    comments: pick(body, ["comments", "comentarios", "mensaje", "message", "consulta"])?.slice(0, 2000) ?? null,
    externalId: pick(body, ["externalId", "external_id", "pedido", "id_pedido", "lead_id", "id"])?.slice(0, 80) ?? null,
  };
}

/** Source keys are shown in filters: letters, numbers, _ and -. */
export function slugSourceKey(name: string): string {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}
