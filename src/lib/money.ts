const ARS = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 0,
});

/** "$ 125.000" — accepts numeric strings from Postgres. "" when not a number. */
export function formatMoneyArs(value: string | number | null | undefined): string {
  if (value == null || value === "") return "";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "";
  return ARS.format(n);
}

/**
 * Parses "125000", "125.000", "125.000,50" or "$ 125.000" into a numeric
 * string for a `numeric` column. null when empty or invalid / negative.
 */
export function parseMoneyInput(value: unknown): string | null {
  if (value == null) return null;
  let s = String(value).trim().replace(/[$\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return null;
  return String(Math.round(n * 100) / 100);
}
