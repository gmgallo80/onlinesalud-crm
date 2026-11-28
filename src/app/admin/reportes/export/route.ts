import { db, isDbConfigured } from "@/db";
import { getDashboardDateRange } from "@/features/dashboard/period";
import { canViewAllLeads } from "@/lib/auth/policies";
import { requireAuthOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganization } from "@/lib/org";
import { loadSalesReport } from "@/services/sales-reports";
import { getStageLabels } from "@/services/stage-labels";
import { formatRate } from "@/features/reports/sales-metrics";
import { csvCell } from "@/lib/csv";

const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(request: Request) {
  if (!isDbConfigured()) return new Response("Base de datos no configurada", { status: 503 });
  let session;
  try {
    session = await requireAuthOrThrow();
  } catch {
    return new Response("No autorizado", { status: 401 });
  }
  const url = new URL(request.url);
  const org = await getDefaultOrganization();
  if (!org) return new Response("Organización no encontrada", { status: 503 });
  const dbUserId = await resolveDbUserId(session);
  const timeZone = org.timezone || "America/Argentina/Buenos_Aires";
  const range = getDashboardDateRange(url.searchParams.get("period") ?? "month", timeZone);
  const all = canViewAllLeads(session.role);
  const vendedor = url.searchParams.get("vendedor");
  const prepaga = url.searchParams.get("prepaga");
  const report = await loadSalesReport(
    db,
    {
      orgId: org.id,
      role: session.role,
      dbUserId,
      sellerId: all && vendedor && (vendedor === "none" || UUID.test(vendedor)) ? vendedor : null,
      providerId: prepaga && UUID.test(prepaga) ? prepaga : null,
    },
    { ...range, timeZone }
  );
  const labels = await getStageLabels(db, org.id);

  const lines: string[][] = [["Reporte de ventas", `${report.fromYmd} a ${report.toYmd}`], []];
  lines.push(["Embudo", "Etapa", "Alcanzaron", "Ahora", "% de la anterior"]);
  for (const s of report.funnel.steps) lines.push(["", labels[s.stage], String(s.reached), String(s.current), formatRate(s.rateFromPrevious)]);
  lines.push([]);
  for (const [title, rows] of [
    ["Por vendedor", report.bySeller],
    ["Por prepaga", report.byProvider],
    ["Por fuente / campaña", report.bySource],
  ] as const) {
    lines.push([title, "Nombre", "Leads", "Cotizados", "Altas", "Perdidos", "Conversión", "Cartera mensual"]);
    for (const r of rows) lines.push(["", r.label, String(r.leads), String(r.quoted), String(r.won), String(r.lost), formatRate(r.conversion), String(r.wonAmount)]);
    lines.push([]);
  }
  lines.push(["Tiempo por etapa", "Etapa", "Casos", "Promedio (días)", "Mediana (días)"]);
  for (const r of report.stageTimes.rows) lines.push(["", labels[r.stage], String(r.samples), String(r.avgDays ?? ""), String(r.medianDays ?? "")]);
  lines.push([]);
  lines.push(["Altas", "Fecha de alta", "Prepaga", "Vendedor", "Valor mensual", "Oportunidad"]);
  for (const s of report.sales.sales) lines.push(["", s.enrollmentDate ?? "", s.quotedProviderName ?? "", s.assigneeName ?? "", String(s.quotedAmount ?? ""), s.id]);

  const body = "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reporte-ventas-${report.fromYmd}-${report.toYmd}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
