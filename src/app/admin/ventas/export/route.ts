import { db, isDbConfigured } from "@/db";
import { COMMISSION_STATUS_LABELS, FIRST_INSTALLMENT_LABELS, SALE_STATUS_LABELS, isCommissionStatus, isFirstInstallment, isSaleStatus } from "@/features/sales/constants";
import { parseSalesFilters } from "@/features/sales/filters";
import { canViewAllLeads } from "@/lib/auth/policies";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { csvCell } from "@/lib/csv";
import { getDefaultOrganizationId } from "@/lib/org";
import { listSales } from "@/services/sales";
import { INCOME_TYPE_LABELS } from "@/types";

export async function GET(request: Request) {
  if (!isDbConfigured()) return new Response("Base de datos no configurada", { status: 503 });
  let session;
  try {
    session = await requireAuthOrThrow();
  } catch {
    return new Response("No autorizado", { status: 401 });
  }
  const url = new URL(request.url);
  const f = parseSalesFilters(Object.fromEntries(url.searchParams.entries()));
  const orgId = await getDefaultOrganizationId();
  const rows = await listSales(db, { orgId, dbUserId: await resolveDbUserId(session), seeAll: canViewAllLeads(session.role) }, f);
  const head = ["Cobro", "Vendedor", "Titular", "Estado", "Situación", "Fecha cierre", "Vigencia", "Cápitas", "Prepaga", "Plan", "1ra cuota paga", "Cuota final", "Fact. comisionable", "% comisión", "Comisión vendedor", "Período de cobro", "Liquidada", "Residencia", "Comentario"];
  const lines = [head, ...rows.map((r) => [
    isCommissionStatus(r.commissionStatus) ? COMMISSION_STATUS_LABELS[r.commissionStatus] : r.commissionStatus,
    r.sellerName ?? "",
    [r.firstName, r.lastName].filter(Boolean).join(" "),
    isSaleStatus(r.status) ? SALE_STATUS_LABELS[r.status] : r.status,
    r.incomeType ? INCOME_TYPE_LABELS[r.incomeType] : "",
    r.closedAt,
    r.effectiveFrom ?? "",
    String(r.capitas),
    r.provider ?? "",
    r.plan ?? "",
    isFirstInstallment(r.firstInstallmentPaid) ? FIRST_INSTALLMENT_LABELS[r.firstInstallmentPaid] : "",
    r.finalFee ?? "",
    r.commissionableAmount ?? "",
    r.commissionPct ?? "",
    r.commissionAmount ?? "",
    r.commissionPeriod ?? "",
    r.liquidatedAt ?? "",
    r.zone ?? "",
    r.comment ?? "",
  ])];
  const body = "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ventas.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
