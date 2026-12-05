/** Money math for sales. Inputs/outputs are numeric strings (Postgres `numeric`) or null. */

function num(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function money(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

/** Parses a percentage like "45", "45,5" or "45%". null when empty/invalid or outside 0–100. */
export function parsePercentInput(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim().replace("%", "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return String(Math.round(n * 100) / 100);
}

/** Cuota con descuento = base × (1 − descuento%). */
export function discountedFee(base: string | number | null, discountPct: string | number | null): string | null {
  const b = num(base);
  if (b == null) return null;
  const d = num(discountPct) ?? 0;
  return money(b * (1 - d / 100));
}

/** Comisión = facturación comisionable × %. */
export function commissionAmount(commissionable: string | number | null, pct: string | number | null): string | null {
  const a = num(commissionable);
  const p = num(pct);
  if (a == null || p == null) return null;
  return money((a * p) / 100);
}

/** Seller % wins over the organization default; null when neither is set. */
export function resolveCommissionPct(userPct: string | number | null | undefined, orgDefaultPct: string | number | null | undefined): string | null {
  const u = num(userPct ?? null);
  if (u != null) return String(u);
  const o = num(orgDefaultPct ?? null);
  return o != null ? String(o) : null;
}

/** "YYYY-MM" or null. */
export function parsePeriod(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
}

export function sum(values: (string | number | null | undefined)[]): number {
  return values.reduce<number>((acc, v) => acc + (num(v ?? null) ?? 0), 0);
}
