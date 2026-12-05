import Link from "next/link";

import { formatDateTime } from "@/lib/datetime";
import { formatMoneyArs } from "@/lib/money";
import { displayName } from "@/lib/utils";
import type { loadMyDay } from "@/services/my-day";
import type { LeadStage } from "@/types";

type MyDay = Awaited<ReturnType<typeof loadMyDay>>;

function Kpi({ href, label, value, sub, tone }: { href: string; label: string; value: string | number; sub?: string; tone?: "red" | "amber" }) {
  return (
    <Link href={href} className="rounded-xl border border-slate-200 bg-white p-4 hover:border-teal-300">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : "text-slate-900"}`}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-slate-500">{sub}</p> : null}
    </Link>
  );
}

function TaskList({ items, empty }: { items: MyDay["overdue"]; empty: string }) {
  if (!items.length) return <p className="py-3 text-sm text-slate-400">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((t) => (
        <li key={t.id} className="py-2 text-sm">
          {t.leadId ? <Link href={`/admin/leads/${t.leadId}`} className="font-medium text-slate-800 hover:text-teal-700">{displayName(t.firstName, t.lastName)}</Link> : <span className="font-medium">Sin oportunidad</span>}
          <p className="text-xs text-slate-500">{t.title} · {t.dueAt ? formatDateTime(t.dueAt) : "sin fecha"}</p>
        </li>
      ))}
    </ul>
  );
}

export function MyDayPanel({ day, stageLabels }: { day: MyDay; stageLabels: Record<LeadStage, string> }) {
  const parts = (["NEW", "CONTACTED", "QUOTED", "DOCUMENTATION", "SUBMITTED"] as LeadStage[])
    .filter((s) => day.withoutAction.byStage[s])
    .map((s) => `${day.withoutAction.byStage[s]} ${stageLabels[s].toLowerCase()}`);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi href="/admin/pipeline" label="En el tablero" value={day.pipelineActive} sub="activas sin cerrar" />
        <Kpi href="/admin/tasks" label="Acciones para hoy" value={day.tasksToday} sub={day.tasksOverdue ? `+ ${day.tasksOverdue} atrasadas` : "nada atrasado"} tone={day.tasksOverdue ? "red" : undefined} />
        <Kpi href="/admin/ventas?fecha=month" label="Cierres del mes" value={day.month.sales} sub={`${day.month.capitas} cápitas · ${formatMoneyArs(day.month.billed) || "$ 0"}`} />
        <Kpi href="/admin/pipeline?accion=none" label="Abiertas sin acción" value={day.withoutAction.total} sub={[...parts, day.unopened ? `${day.unopened} sin abrir` : null].filter(Boolean).join(" · ") || "todas con próxima acción"} tone={day.withoutAction.total ? "amber" : undefined} />
        <Kpi href="/admin/inbox" label="Mensajes sin leer" value={day.unread} sub={day.unread ? "conversaciones esperando" : "todo al día"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold">📅 Hoy</h2>
          <TaskList items={day.today} empty="Nada agendado para hoy." />
        </section>
        <section className="rounded-xl border border-red-100 bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold text-red-700">⚠ Atrasadas ({day.tasksOverdue})</h2>
          <TaskList items={day.overdue} empty="Sin atrasos." />
          {day.tasksOverdue > day.overdue.length ? <Link href="/admin/tasks?vista=vencidas" className="text-xs text-teal-700">+{day.tasksOverdue - day.overdue.length} más →</Link> : null}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold">💬 Mensajes</h2>
          {day.unreadList.length ? (
            <ul className="divide-y divide-slate-100">
              {day.unreadList.map((c) => (
                <li key={c.id} className="py-2 text-sm">
                  <Link href={`/admin/inbox?conversation=${c.id}`} className="font-medium text-slate-800 hover:text-teal-700">{displayName(c.firstName, c.lastName)}</Link>
                  <p className="line-clamp-1 text-xs text-slate-500">{c.preview ?? ""}</p>
                </li>
              ))}
            </ul>
          ) : <p className="py-3 text-sm text-slate-400">Sin mensajes nuevos por ahora.</p>}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold">➡ Próximas acciones</h2>
          <TaskList items={day.next} empty="No hay acciones programadas." />
        </section>
      </div>
    </div>
  );
}
