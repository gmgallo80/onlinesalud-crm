import { Suspense } from "react";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { getDashboardDateRange } from "@/features/dashboard/period";
import { DashboardPeriodSelector } from "@/features/dashboard/period-selector";
import { SalesReportView } from "@/features/reports/sales-report-view";
import { canViewAllLeads } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganization } from "@/lib/org";
import { listProvidersWithPlans } from "@/services/health-providers";
import { listAssignableUsers } from "@/services/ownership";
import { loadSalesReport } from "@/services/sales-reports";
import { getStageLabels } from "@/services/stage-labels";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; vendedor?: string; prepaga?: string }>;
}) {
  const session = await requireAuth();
  const params = await searchParams;
  if (!isDbConfigured()) {
    return <PageHeader title="Reportes" description="Configurá la base de datos para ver reportes." />;
  }
  const org = await getDefaultOrganization();
  if (!org) {
    return <PageHeader title="Reportes" description="No se encontró la organización. Corré el seed." />;
  }
  const dbUserId = await resolveDbUserId(session);
  const timeZone = org.timezone || "America/Argentina/Buenos_Aires";
  const range = getDashboardDateRange(params.period ?? "month", timeZone);
  const all = canViewAllLeads(session.role);
  const sellerId = all && params.vendedor && (params.vendedor === "none" || UUID.test(params.vendedor)) ? params.vendedor : null;
  const providerId = params.prepaga && UUID.test(params.prepaga) ? params.prepaga : null;

  const [report, stageLabels, providers, sellers] = await Promise.all([
    loadSalesReport(db, { orgId: org.id, role: session.role, dbUserId, sellerId, providerId }, { ...range, timeZone }),
    getStageLabels(db, org.id),
    listProvidersWithPlans(db, org.id),
    all ? listAssignableUsers(db, org.id) : Promise.resolve([]),
  ]);

  const exportParams = new URLSearchParams();
  exportParams.set("period", range.period);
  if (sellerId) exportParams.set("vendedor", sellerId);
  if (providerId) exportParams.set("prepaga", providerId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reportes de ventas"
        description={`${range.contextLabel} · ${report.fromYmd.split("-").reverse().join("/")} al ${report.toYmd.split("-").reverse().join("/")}${all ? "" : " · tus oportunidades"}`}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Suspense>
          <DashboardPeriodSelector basePath="/admin/reportes" />
        </Suspense>
        <form className="flex flex-wrap items-center gap-2" method="get">
          <input type="hidden" name="period" value={range.period} />
          {all ? (
            <select name="vendedor" defaultValue={sellerId ?? ""} className="h-10 rounded-md border border-input bg-white px-2 text-sm" aria-label="Vendedor">
              <option value="">Todos los vendedores</option>
              <option value="none">Sin asignar</option>
              {sellers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          ) : null}
          <select name="prepaga" defaultValue={providerId ?? ""} className="h-10 rounded-md border border-input bg-white px-2 text-sm" aria-label="Prepaga">
            <option value="">Todas las prepagas</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="submit" className="h-10 rounded-md border border-border bg-white px-3 text-sm font-medium hover:bg-zinc-50">
            Filtrar
          </button>
          <a href={`/admin/reportes/export?${exportParams.toString()}`} className="h-10 rounded-md border border-border bg-white px-3 py-2 text-sm font-medium hover:bg-zinc-50">
            Exportar CSV
          </a>
        </form>
      </div>
      <SalesReportView report={report} stageLabels={stageLabels} />
    </div>
  );
}
