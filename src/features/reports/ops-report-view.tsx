import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTime } from "@/lib/datetime";
import { formatMoneyArs } from "@/lib/money";
import { formatDuration, type loadActivityDay, type loadOpsReport } from "@/services/ops-reports";
import { LOST_REASON_LABELS, type LostReason } from "@/types";

type Ops = Awaited<ReturnType<typeof loadOpsReport>>;
type Activity = Awaited<ReturnType<typeof loadActivityDay>>;

const th = "px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground";
const td = "px-2 py-1.5";

export function OpsReportView({ ops, activity, activityDay }: { ops: Ops; activity: Activity; activityDay: string }) {
  const reasonsUsed = ops.discards.reasons.map((r) => r.reason);
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tiempo de gestión</CardTitle>
            <p className="text-xs text-muted-foreground">Desde que entra la oportunidad hasta la primera acción del vendedor (etapa, nota, tarea, mensaje o mail).</p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-3">
              <div><p className="text-xs text-muted-foreground">Mediana</p><p className="text-lg font-semibold">{formatDuration(ops.handling.medianMinutes)}</p></div>
              <div><p className="text-xs text-muted-foreground">Promedio</p><p className="text-lg font-semibold">{formatDuration(ops.handling.avgMinutes)}</p></div>
              <div><p className="text-xs text-muted-foreground">Sin gestionar</p><p className={`text-lg font-semibold ${ops.handling.pending ? "text-amber-600" : ""}`}>{ops.handling.pending}</p></div>
            </div>
            <table className="w-full">
              <thead><tr><th className={th}>Vendedor</th><th className={th}>Gestionadas</th><th className={th}>Pendientes</th><th className={th}>Mediana</th></tr></thead>
              <tbody>
                {ops.handling.rows.map((r) => (
                  <tr key={r.seller} className="border-t border-border/60"><td className={td}>{r.seller}</td><td className={td}>{r.handled}</td><td className={td}>{r.pending}</td><td className={td}>{formatDuration(r.medianMinutes)}</td></tr>
                ))}
                {!ops.handling.rows.length ? <tr><td className={td} colSpan={4}>Sin oportunidades en el período.</td></tr> : null}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Descartados y nunca respondieron</CardTitle>
            <p className="text-xs text-muted-foreground">Oportunidades que pasaron a Perdido en el período, por motivo.</p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-3">
              <div><p className="text-xs text-muted-foreground">Total</p><p className="text-lg font-semibold">{ops.discards.total}</p></div>
              <div><p className="text-xs text-muted-foreground">Nunca respondieron</p><p className="text-lg font-semibold">{ops.discards.noResponse}</p></div>
              <div><p className="text-xs text-muted-foreground">…automáticos</p><p className="text-lg font-semibold">{ops.discards.noResponseAuto}</p></div>
            </div>
            <ul className="divide-y divide-border/60">
              {ops.discards.reasons.map((r) => (
                <li key={r.reason} className="flex justify-between py-1"><span>{LOST_REASON_LABELS[r.reason]}</span><span className="tabular-nums">{r.n} · {ops.discards.total ? Math.round((r.n / ops.discards.total) * 100) : 0}%</span></li>
              ))}
            </ul>
            {ops.discards.bySeller.length ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead><tr><th className={th}>Vendedor</th>{reasonsUsed.map((r) => <th key={r} className={th}>{LOST_REASON_LABELS[r]}</th>)}<th className={th}>Total</th></tr></thead>
                  <tbody>
                    {ops.discards.bySeller.map((s) => (
                      <tr key={s.seller} className="border-t border-border/60">
                        <td className={td}>{s.seller}</td>
                        {reasonsUsed.map((r: LostReason) => <td key={r} className={td}>{s.counts[r] ?? 0}</td>)}
                        <td className={`${td} font-medium`}>{s.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Liquidación</CardTitle>
          <p className="text-xs text-muted-foreground">Ventas liquidadas por la prepaga en el período, y ventas presentadas que todavía no se liquidaron (cerradas hasta el mes anterior).</p>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <div><p className="text-xs text-muted-foreground">Liquidado</p><p className="text-lg font-semibold">{formatMoneyArs(ops.liquidation.amount) || "$ 0"}</p></div>
            <div><p className="text-xs text-muted-foreground">Ventas liquidadas</p><p className="text-lg font-semibold">{ops.liquidation.sales}</p></div>
            <div><p className="text-xs text-muted-foreground">Cápitas liquidadas</p><p className="text-lg font-semibold">{ops.liquidation.capitas}</p></div>
            {ops.liquidation.windows.map((w) => (
              <div key={w.months}><p className="text-xs text-muted-foreground">Sin liquidar · {w.months === 1 ? "último mes" : `últimos ${w.months} meses`}</p><p className={`text-lg font-semibold ${w.pending ? "text-amber-600" : ""}`}>{w.pending} / {w.total}</p></div>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {([["Por prepaga", ops.liquidation.byProvider], ["Por vendedor", ops.liquidation.bySeller]] as const).map(([title, rows]) => (
              <table key={title} className="w-full">
                <thead><tr><th className={th}>{title}</th><th className={th}>Ventas</th><th className={th}>Cápitas</th><th className={th}>Liquidado</th></tr></thead>
                <tbody>
                  {rows.map((r) => <tr key={r.label} className="border-t border-border/60"><td className={td}>{r.label}</td><td className={td}>{r.sales}</td><td className={td}>{r.capitas}</td><td className={td}>{formatMoneyArs(r.amount)}</td></tr>)}
                  {!rows.length ? <tr><td className={td} colSpan={4}>Todavía no hay liquidaciones en el período.</td></tr> : null}
                </tbody>
              </table>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Actividad de conexión</CardTitle>
          <form className="flex items-center gap-2 text-sm">
            <input type="date" name="dia" defaultValue={activityDay} className="h-9 rounded-md border border-input bg-white px-2" aria-label="Día" />
            <button className="h-9 rounded-md border px-3">Ver</button>
          </form>
        </CardHeader>
        <CardContent className="text-sm">
          <table className="w-full">
            <thead><tr><th className={th}>Usuario</th><th className={th}>Primera</th><th className={th}>Última</th><th className={th}>Activo ≈</th></tr></thead>
            <tbody>
              {activity.map((a) => (
                <tr key={a.name + a.first.toISOString()} className="border-t border-border/60"><td className={td}>{a.name}</td><td className={td}>{formatTime(a.first)}</td><td className={td}>{formatTime(a.last)}</td><td className={td}>{formatDuration(a.seconds / 60)}</td></tr>
              ))}
              {!activity.length ? <tr><td className={td} colSpan={4}>Nadie se conectó ese día (se registra con el CRM abierto).</td></tr> : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
