import Link from "next/link";
import { Suspense } from "react";

import { ForbiddenNotice, isForbiddenError } from "@/components/admin/forbidden-notice";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { getDashboardDateRange } from "@/features/dashboard/period";
import { DashboardPeriodSelector } from "@/features/dashboard/period-selector";
import { FunnelCard, SalesKpis } from "@/features/reports/sales-report-view";
import { canViewAllLeads } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganization } from "@/lib/org";
import { loadHomeCounters, loadSalesReport } from "@/services/sales-reports";
import { getStageLabels } from "@/services/stage-labels";
import { loadMyDay } from "@/services/my-day";
import { MyDayPanel } from "@/features/dashboard/my-day";
import type { LeadStage } from "@/types";

const OPEN: LeadStage[] = ["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED"];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; error?: string | string[] }>;
}) {
  const session = await requireAuth();
  const { period, error } = await searchParams;
  const forbidden = isForbiddenError(error) ? <ForbiddenNotice /> : null;
  const org = isDbConfigured() ? await getDefaultOrganization() : null;

  if (!org) {
    return (
      <div className="space-y-6">
        {forbidden}
        <PageHeader title={`Hola, ${session.fullName.split(" ")[0]}`} description="Opciones de Salud CRM" />
        <p className="text-sm text-muted-foreground">
          Configurá DATABASE_URL y corré las migraciones y el seed para ver el panel.
        </p>
      </div>
    );
  }

  const dbUserId = await resolveDbUserId(session);
  const timeZone = org.timezone || "America/Argentina/Buenos_Aires";
  const range = getDashboardDateRange(period ?? "month", timeZone);
  const scope = { orgId: org.id, role: session.role, dbUserId };
  const [report, counters, stageLabels, myDay] = await Promise.all([
    loadSalesReport(db, scope, { ...range, timeZone }),
    loadHomeCounters(db, scope, new Date()),
    getStageLabels(db, org.id),
    loadMyDay(db, scope),
  ]);
  const all = canViewAllLeads(session.role);

  return (
    <div className="space-y-6">
      {forbidden}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <PageHeader
          title={`Hola, ${session.fullName.split(" ")[0]}`}
          description={`${range.contextLabel}${all ? " · todo el equipo" : " · tus oportunidades"}`}
        />
        <Suspense>
          <DashboardPeriodSelector />
        </Suspense>
      </div>

      <MyDayPanel day={myDay} stageLabels={stageLabels} />

      <SalesKpis report={report} stageLabels={stageLabels} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ahora</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Link href="/admin/tasks?vista=vencidas" className="rounded-lg border border-border p-3 hover:bg-zinc-50">
                <p className="text-xs text-muted-foreground">Tareas vencidas</p>
                <p className={`text-xl font-semibold tabular-nums ${counters.tasksOverdue ? "text-red-600" : ""}`}>{counters.tasksOverdue}</p>
              </Link>
              <Link href="/admin/tasks" className="rounded-lg border border-border p-3 hover:bg-zinc-50">
                <p className="text-xs text-muted-foreground">Tareas próximas 24 h</p>
                <p className="text-xl font-semibold tabular-nums">{counters.tasksNext24h}</p>
              </Link>
              <Link href="/admin/pipeline" className="rounded-lg border border-border p-3 hover:bg-zinc-50">
                <p className="text-xs text-muted-foreground">Oportunidades abiertas</p>
                <p className="text-xl font-semibold tabular-nums">{counters.openTotal}</p>
              </Link>
              {all ? (
                <Link href="/admin/leads?responsable=unassigned" className="rounded-lg border border-border p-3 hover:bg-zinc-50">
                  <p className="text-xs text-muted-foreground">Sin vendedor</p>
                  <p className={`text-xl font-semibold tabular-nums ${counters.unassigned ? "text-amber-600" : ""}`}>{counters.unassigned}</p>
                </Link>
              ) : null}
            </div>
            <ul className="divide-y divide-border/60">
              {OPEN.map((s) => (
                <li key={s} className="flex justify-between py-1.5">
                  <Link href={`/admin/leads?estado=${s}`} className="hover:underline">
                    {stageLabels[s]}
                  </Link>
                  <span className="tabular-nums">{counters.openByStage[s] ?? 0}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <FunnelCard report={report} stageLabels={stageLabels} />
      </div>

      <p className="text-sm">
        <Link href={`/admin/reportes?period=${range.period}`} className="font-medium text-brand hover:underline">
          Ver reportes completos →
        </Link>
      </p>
    </div>
  );
}
