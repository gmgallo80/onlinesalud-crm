import Link from "next/link";
import { CalendarPlus } from "lucide-react";

import { formatDayMonth } from "@/lib/datetime";

import { AgendaCard, type AgendaCardItem } from "./ui";

function Group({ title, items, empty }: { title: string; items: AgendaCardItem[]; empty: string }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
      {items.length ? (
        items.map((item) => (
          <div key={item.id} className="flex items-start gap-2">
            <span className="mt-4 w-11 shrink-0 text-xs font-semibold text-slate-500">{formatDayMonth(item.startsAt)}</span>
            <div className="min-w-0 flex-1">
              <AgendaCard item={item} />
            </div>
          </div>
        ))
      ) : (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">{empty}</p>
      )}
    </div>
  );
}

/** Appointments of a contact or opportunity, already filtered by the viewer's agenda scope. */
export function LinkedAppointments({ upcoming, past, newHref }: { upcoming: AgendaCardItem[]; past: AgendaCardItem[]; newHref: string }) {
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">Agenda</h2>
          <p className="text-xs text-slate-500">Reuniones, llamadas y videollamadas que podés ver.</p>
        </div>
        <Link href={newHref} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800">
          <CalendarPlus className="size-4" /> Nueva cita
        </Link>
      </div>
      <Group title="Próximas" items={upcoming} empty="No hay citas próximas." />
      <Group title="Historial" items={past} empty="Todavía no hay citas pasadas." />
    </section>
  );
}
