export const SALE_STATUSES = ["NEW", "PRESENTED", "APPROVED", "ACTIVE", "REJECTED", "CANCELLED"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  NEW: "Cargada",
  PRESENTED: "Presentada a la prepaga",
  APPROVED: "Aprobada",
  ACTIVE: "Vigente",
  REJECTED: "Rechazada",
  CANCELLED: "Anulada",
};

export const FIRST_INSTALLMENT_OPTIONS = ["YES", "UNKNOWN", "NOT_YET"] as const;
export type FirstInstallmentPaid = (typeof FIRST_INSTALLMENT_OPTIONS)[number];
export const FIRST_INSTALLMENT_LABELS: Record<FirstInstallmentPaid, string> = {
  YES: "Sí",
  UNKNOWN: "No sé",
  NOT_YET: "Aún no",
};

export const COMMISSION_STATUSES = ["PENDING", "PAID"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  PENDING: "Pendiente",
  PAID: "Cobrada",
};

export function isSaleStatus(v: unknown): v is SaleStatus {
  return typeof v === "string" && (SALE_STATUSES as readonly string[]).includes(v);
}
export function isFirstInstallment(v: unknown): v is FirstInstallmentPaid {
  return typeof v === "string" && (FIRST_INSTALLMENT_OPTIONS as readonly string[]).includes(v);
}
export function isCommissionStatus(v: unknown): v is CommissionStatus {
  return typeof v === "string" && (COMMISSION_STATUSES as readonly string[]).includes(v);
}
