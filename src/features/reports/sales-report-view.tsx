import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoneyArs } from "@/lib/money";
import { LOST_REASON_LABELS, type LeadStage } from "@/types";
import type { SalesReport } from "@/services/sales-reports";
import { formatDays, formatRate, type ConversionRow } from "./sales-metrics";

const th = "px-3 py-2 text-left text-xs font-medium text-muted-foreground";
const td = "px-3 py-2 text-sm";

function Kpi({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-white p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ConversionTable({ title, rows, firstColumn }: { title: string; rows: ConversionRow[]; firstColumn: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0 sm:p-0">
        {rows.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">Sin datos en el período.</p>
        ) : (
          <table className="w-full min-w-[34rem]">
            <thead className="border-b border-border">
              <tr>
                <th className={th}>{firstColumn}</th>
                <th className={`${th} text-right`}>Leads</th>
                <th className={`${th} text-right`}>Cotizados</th>
                <th className={`${th} text-right`}>Altas</th>
                <th className={`${th} text-right`}>Perdidos</th>
                <th className={`${th} text-right`}>Conversión</th>
                <th className={`${th} text-right`}>Cartera mensual</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-border/60 last:border-0">
                  <td className={`${td} font-medium`}>{r.label}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.leads}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.quoted}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.won}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.lost}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatRate(r.conversion)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.wonAmount ? formatMoneyArs(r.wonAmount) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

export function SalesKpis({ report, stageLabels }: { report: SalesReport; stageLabels: Record<LeadStage, string> }) {
  const quoted = report.funnel.steps.find((s) => s.stage === "QUOTED")?.reached ?? 0;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="Leads nuevos" value={report.cohortSize} hint="Creados en el período" />
      <Kpi label={`${stageLabels.QUOTED} (del período)`} value={quoted} hint={formatRate(report.cohortSize ? quoted / report.cohortSize : null) + " de los leads"} />
      <Kpi label="Altas del período" value={report.sales.count} hint="Por fecha de alta" />
      <Kpi label="Cartera mensual nueva" value={report.sales.monthlyAmount ? formatMoneyArs(report.sales.monthlyAmount) : "—"} hint="Suma del valor cotizado de las altas" />
    </div>
  );
}

export function FunnelCard({ report, stageLabels }: { report: SalesReport; stageLabels: Record<LeadStage, string> }) {
  const max = Math.max(1, report.funnel.steps[0]?.reached ?? 0);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Embudo por etapa</CardTitle>
        <p className="text-xs text-muted-foreground">
          Leads creados en el período y la etapa más avanzada que alcanzaron (un perdido cuenta en las etapas que pasó).
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {report.funnel.steps.map((s) => (
          <div key={s.stage}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{stageLabels[s.stage]}</span>
              <span className="tabular-nums text-muted-foreground">
                {s.reached}
                {s.rateFromPrevious != null ? ` · ${formatRate(s.rateFromPrevious)} de la anterior` : ""}
                {s.current ? ` · ${s.current} ahora` : ""}
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-zinc-100">
              <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.round((s.reached / max) * 100)}%` }} />
            </div>
          </div>
        ))}
        <p className="pt-2 text-sm text-muted-foreground">
          {stageLabels.LOST}: {report.funnel.lost}
        </p>
      </CardContent>
    </Card>
  );
}

export function SalesReportView({ report, stageLabels }: { report: SalesReport; stageLabels: Record<LeadStage, string> }) {
  return (
    <div className="space-y-6">
      <SalesKpis report={report} stageLabels={stageLabels} />
      <div className="grid gap-6 lg:grid-cols-2">
        <FunnelCard report={report} stageLabels={stageLabels} />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tiempo en cada etapa</CardTitle>
            <p className="text-xs text-muted-foreground">Promedio y mediana de lo que tardan en salir de cada etapa.</p>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0 sm:p-0">
            <table className="w-full">
              <thead className="border-b border-border">
                <tr>
                  <th className={th}>Etapa</th>
                  <th className={`${th} text-right`}>Casos</th>
                  <th className={`${th} text-right`}>Promedio</th>
                  <th className={`${th} text-right`}>Mediana</th>
                </tr>
              </thead>
              <tbody>
                {report.stageTimes.rows.map((r) => (
                  <tr key={r.stage} className="border-b border-border/60">
                    <td className={td}>{stageLabels[r.stage]}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.samples}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatDays(r.avgDays)}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatDays(r.medianDays)}</td>
                  </tr>
                ))}
                <tr>
                  <td className={`${td} font-medium`}>Del ingreso al alta</td>
                  <td className={`${td} text-right tabular-nums`}>{report.stageTimes.daysToWon.samples}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatDays(report.stageTimes.daysToWon.avgDays)}</td>
                  <td className={`${td} text-right tabular-nums`}>{formatDays(report.stageTimes.daysToWon.medianDays)}</td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <ConversionTable title="Conversión por vendedor" rows={report.bySeller} firstColumn="Vendedor" />
      <ConversionTable title="Conversión por prepaga cotizada" rows={report.byProvider} firstColumn="Prepaga" />
      <ConversionTable title="Conversión por fuente / campaña" rows={report.bySource} firstColumn="Origen" />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Altas del período</CardTitle>
          </CardHeader>
          <CardContent>
            {report.sales.sales.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay altas con fecha en el período.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {report.sales.sales.slice(0, 50).map((s) => (
                  <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                    <Link href={`/admin/leads/${s.id}`} className="font-medium text-brand hover:underline">
                      {s.quotedProviderName ?? "Prepaga"} · {s.assigneeName ?? "Sin asignar"}
                    </Link>
                    <span className="tabular-nums text-muted-foreground">
                      {s.enrollmentDate?.split("-").reverse().join("/")}
                      {s.quotedAmount ? ` · ${formatMoneyArs(s.quotedAmount)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Motivos de pérdida</CardTitle>
          </CardHeader>
          <CardContent>
            {report.lostReasons.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin pérdidas en el período.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {report.lostReasons.map((r) => (
                  <li key={r.reason} className="flex justify-between gap-2">
                    <span>{r.reason === "UNSPECIFIED" ? "Sin motivo" : LOST_REASON_LABELS[r.reason]}</span>
                    <span className="tabular-nums">{r.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
