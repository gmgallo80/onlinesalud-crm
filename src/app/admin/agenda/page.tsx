import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  STATUS_LABELS,
  TYPE_LABELS,
  zonedToday,
  type AppointmentStatus,
  type AppointmentType,
} from "@/features/agenda/domain";
import { AgendaCard, AgendaChip } from "@/features/agenda/ui";
import { dayHeading, groupByDay, viewRange, VIEW_LABELS, VIEWS, WEEKDAYS, type AgendaView } from "@/features/agenda/views";
import { readGoogleCalendarConfig } from "@/integrations/google-calendar/config";
import { requireAuth } from "@/lib/auth/require-auth";
import { cn } from "@/lib/utils";
import { managesAllAppointments } from "@/services/agenda";
import { listAppointments, type AppointmentListItem } from "@/services/agenda-queries";
import { contactViewer } from "@/services/contact-workspace";
import { connectionView } from "@/services/google-calendar-connection";
import { listAssignableUsers } from "@/services/ownership";

type Search = { vista?: string; fecha?: string; responsable?: string; tipo?: string; estado?: string };

const field = "min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 text-sm";

export default async function AgendaPage({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireAuth();
  const params = await searchParams;
  const viewer = await contactViewer(session);
  const coordination = managesAllAppointments(viewer);
  const now = new Date();
  const range = viewRange(params.vista, params.fecha, now);
  const type = (APPOINTMENT_TYPES as readonly string[]).includes(params.tipo ?? "") ? (params.tipo as AppointmentType) : undefined;
  const status = (APPOINTMENT_STATUSES as readonly string[]).includes(params.estado ?? "") ? (params.estado as AppointmentStatus) : undefined;
  const responsable = coordination && params.responsable ? params.responsable : undefined;

  const items = isDbConfigured()
    ? await listAppointments(viewer, { from: range.from, to: range.to, assignedToId: responsable, types: type ? [type] : undefined, statuses: status ? [status] : undefined })
    : [];
  const team = coordination ? await listAssignableUsers(db, viewer.organizationId) : [];
  const google = await connectionView(db, viewer, readGoogleCalendarConfig().ok);
  const byDay = groupByDay(items);
  const today = zonedToday(now);

  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams();
    const merged: Search = { vista: range.view, fecha: range.anchor, responsable, tipo: type, estado: status, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    return `/admin/agenda?${q.toString()}`;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={coordination ? "Agenda comercial" : "Mi agenda"}
        description="Reuniones, llamadas y videollamadas. Horario de Buenos Aires."
        actions={
          <>
            <Link href="/admin/agenda/google" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium hover:bg-slate-50">
              <CalendarDays className="size-4 text-sky-700" />
              Google Calendar:{" "}
              <span className={google.status === "ACTIVE" ? "text-emerald-700" : google.status === "NEEDS_RECONNECT" ? "text-orange-700" : "text-slate-500"}>
                {google.status === "ACTIVE" ? "conectado" : google.status === "NEEDS_RECONNECT" ? "reconectar" : "sin conectar"}
              </span>
            </Link>
            <Link href="/admin/agenda/nueva" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800">
              <Plus className="size-4" /> Nueva cita
            </Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Vista de la agenda" className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {VIEWS.map((v) => (
            <Link
              key={v}
              href={href({ vista: v })}
              aria-current={range.view === v ? "page" : undefined}
              className={cn("rounded-lg px-3 py-2 text-sm font-medium sm:px-4", range.view === v ? "bg-sky-50 text-sky-800" : "text-slate-500 hover:bg-slate-50")}
            >
              {VIEW_LABELS[v]}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <Link href={href({ fecha: range.prev })} aria-label="Anterior" className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={href({ fecha: today })} className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium hover:bg-slate-50">
            Hoy
          </Link>
          <Link href={href({ fecha: range.next })} aria-label="Siguiente" className="inline-flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <ChevronRight className="size-4" />
          </Link>
        </div>
      </div>

      <form className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:gap-3 sm:p-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end" action={withBase("/admin/agenda")}>
        <input type="hidden" name="vista" value={range.view} />
        <label className="min-w-0 space-y-1 text-sm">
          <span className="text-slate-600">Fecha</span>
          <input className={field} type="date" name="fecha" defaultValue={range.anchor} />
        </label>
        {coordination ? (
          <label className="min-w-0 space-y-1 text-sm">
            <span className="text-slate-600">Responsable</span>
            <select className={field} name="responsable" defaultValue={responsable ?? ""}>
              <option value="">Todo el equipo</option>
              {team.map((u) => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="min-w-0 space-y-1 text-sm">
          <span className="text-slate-600">Tipo</span>
          <select className={field} name="tipo" defaultValue={type ?? ""}>
            <option value="">Todos</option>
            {APPOINTMENT_TYPES.map((t) => (
              <option key={t} value={t}>{TYPE_LABELS[t]}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          <span className="text-slate-600">Estado</span>
          <select className={field} name="estado" defaultValue={status ?? ""}>
            <option value="">Todos</option>
            {APPOINTMENT_STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
        </label>
        <button className="col-span-2 min-h-11 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 lg:col-span-1" type="submit">
          Filtrar
        </button>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-3 sm:p-5">
        <h2 className="mb-4 text-lg font-semibold text-slate-900 first-letter:uppercase">{range.title}</h2>
        <AgendaBody view={range.view} days={range.days} byDay={byDay} today={today} anchor={range.anchor} href={href} showAssignee={coordination} />
        {!items.length ? <p className="mt-4 rounded-lg bg-slate-50 p-6 text-center text-sm text-slate-500">No hay citas en este período con los filtros elegidos.</p> : null}
      </section>
    </div>
  );
}

function AgendaBody({
  view,
  days,
  byDay,
  today,
  anchor,
  href,
  showAssignee,
}: {
  view: AgendaView;
  days: string[];
  byDay: Map<string, AppointmentListItem[]>;
  today: string;
  anchor: string;
  href: (p: Partial<Search>) => string;
  showAssignee: boolean;
}) {
  if (view === "mes") {
    const month = anchor.slice(0, 7);
    return (
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-sm">
        {WEEKDAYS.map((d) => (
          <div key={d} className="bg-slate-50 px-1 py-2 text-center text-xs font-semibold uppercase text-slate-500">{d}</div>
        ))}
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          return (
            <div key={d} className={cn("min-h-16 bg-white p-1 sm:min-h-28 sm:p-1.5", d.slice(0, 7) !== month && "bg-slate-50/70 text-slate-400")}>
              <Link href={href({ vista: "dia", fecha: d })} className={cn("mb-1 inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold", d === today ? "bg-sky-700 text-white" : "hover:bg-slate-100")}>
                {Number(d.slice(8))}
              </Link>
              <div className="hidden space-y-1 sm:block">
                {list.slice(0, 3).map((a) => <AgendaChip key={a.id} item={a} />)}
                {list.length > 3 ? <Link href={href({ vista: "dia", fecha: d })} className="block px-1 text-xs font-medium text-sky-700">+{list.length - 3} más</Link> : null}
              </div>
              {list.length ? (
                <Link
                  href={href({ vista: "dia", fecha: d })}
                  aria-label={`${list.length} ${list.length === 1 ? "cita" : "citas"} el ${Number(d.slice(8))}`}
                  className="block rounded bg-sky-100 px-1 text-center text-[11px] font-semibold text-sky-800 sm:hidden"
                >
                  {list.length}
                </Link>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }
  if (view === "semana") {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-7 md:gap-2">
        {days.map((d, i) => {
          const list = byDay.get(d) ?? [];
          return (
            <div key={d} className={cn("min-w-0 rounded-lg border border-slate-200 p-2", d === today && "border-sky-300 bg-sky-50/40")}>
              <Link href={href({ vista: "dia", fecha: d })} className="mb-2 flex items-baseline gap-1.5 text-sm font-semibold text-slate-700 hover:text-sky-700">
                <span className="uppercase text-slate-500">{WEEKDAYS[i]}</span> {Number(d.slice(8))}/{Number(d.slice(5, 7))}
              </Link>
              <div className="space-y-1.5">
                {list.map((a) => <AgendaChip key={a.id} item={a} wrap />)}
                {!list.length ? <p className="text-xs text-slate-400 md:py-2">Sin citas</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  const visible = view === "dia" ? days : days.filter((d) => byDay.has(d));
  return (
    <div className="space-y-5">
      {visible.map((d) => (
        <div key={d} className="space-y-2">
          {view === "lista" ? <h3 className="text-sm font-semibold text-slate-600 first-letter:uppercase">{dayHeading(d)}</h3> : null}
          {(byDay.get(d) ?? []).map((a) => <AgendaCard key={a.id} item={a} showAssignee={showAssignee} />)}
        </div>
      ))}
    </div>
  );
}
