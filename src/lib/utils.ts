import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export { displayPhone, normalizePhone } from "@/lib/phone";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(...inputs));
}

/** @deprecated Prefer normalizePhone for identity; displayPhone for UI. */
export function formatPhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function displayName(first?: string | null, last?: string | null): string {
  return [first, last].filter(Boolean).join(" ") || "Sin nombre";
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currency: "ARS" | "USD" = "USD"
): string {
  if (amount == null || amount === "") return "—";
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(n);
}

export function pct(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}
