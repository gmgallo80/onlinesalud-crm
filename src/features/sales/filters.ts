import { isCommissionStatus, isSaleStatus, type CommissionStatus, type SaleStatus } from "./constants";

export const SALE_DATE_PRESETS = { month: "Este mes", "3m": "3 meses", "12m": "12 meses", all: "Todo" } as const;
export type SaleDatePreset = keyof typeof SALE_DATE_PRESETS;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Local (Buenos Aires) YYYY-MM-DD for a Date. */
function ymd(d: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function monthsBack(today: string, months: number): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) - months;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${yy}-${String(mm).padStart(2, "0")}-01`;
}

/** Date range for a preset; `all` has no bounds. */
export function presetRange(preset: SaleDatePreset, now = new Date()): { from: string | null; to: string | null } {
  const today = ymd(now);
  if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "3m") return { from: monthsBack(today, 2), to: today };
  if (preset === "12m") return { from: monthsBack(today, 11), to: today };
  return { from: null, to: null };
}

export type RawParams = Record<string, string | string[] | undefined>;

function one(p: RawParams, k: string): string | null {
  const v = p[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim().slice(0, 100) : null;
}

export type ParsedSalesFilters = {
  sellerId: string | null;
  status: SaleStatus | "ALL" | null;
  providerId: string | null;
  incomeType: string | null;
  commissionStatus: CommissionStatus | null;
  period: string | null;
  dateField: "closed" | "created";
  preset: SaleDatePreset | "custom";
  from: string | null;
  to: string | null;
  q: string | null;
};

/** Reads the Ventas page / export query string. Default: this month, by closing date, without cancelled sales. */
export function parseSalesFilters(p: RawParams, now = new Date()): ParsedSalesFilters {
  const statusRaw = one(p, "estado");
  const cobro = one(p, "cobro");
  const presetRaw = one(p, "fecha");
  let from = one(p, "desde");
  let to = one(p, "hasta");
  from = from && DAY.test(from) ? from : null;
  to = to && DAY.test(to) ? to : null;
  let preset: SaleDatePreset | "custom" = presetRaw && presetRaw in SALE_DATE_PRESETS ? (presetRaw as SaleDatePreset) : from || to ? "custom" : "all";
  if (presetRaw === "custom") preset = "custom";
  if (preset !== "custom") ({ from, to } = presetRange(preset, now));
  const periodRaw = one(p, "periodo");
  return {
    sellerId: one(p, "vendedor"),
    status: statusRaw === "ALL" ? "ALL" : isSaleStatus(statusRaw) ? statusRaw : null,
    providerId: one(p, "prepaga"),
    incomeType: one(p, "situacion"),
    commissionStatus: isCommissionStatus(cobro) ? cobro : null,
    period: periodRaw === "_none" || (periodRaw && /^\d{4}-(0[1-9]|1[0-2])$/.test(periodRaw)) ? periodRaw : null,
    dateField: one(p, "por") === "creada" ? "created" : "closed",
    preset,
    from,
    to,
    q: one(p, "q"),
  };
}
