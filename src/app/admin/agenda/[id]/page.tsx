import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";

import { AppointmentActions, OutcomeForm } from "@/features/agenda/appointment-actions";
import { isClosed, SYNC_LABELS } from "@/features/agenda/domain";
import { StatusBadge, SyncBadge, TypeBadge } from "@/features/agenda/ui";
import { requireAuth } from "@/lib/auth/require-auth";
import { formatDateTime, formatTime, formatWeekdayDateTime } from "@/lib/datetime";
import { AgendaAccessError } from "@/services/agenda";
import { getAppointmentDetail, type AppointmentDetail } from "@/services/agenda-queries";
import { contactViewer } from "@/services/contact-workspace";

const HISTORY_LABELS: Record<string, string> = {
  appointment_created: "Cita creada",
  appointment_updated: "Cita editada",
  appointment_status: "Cambio de estado",
  appointment_outcome: "Resultado registrado",
  appointment_sync_retry: "Reintento de sincronización",
  appointment_google_conflict: "Conflicto con Google (prevaleció el CRM)",
  appointment_google_unsupported: "Cambio no compatible en Google",
  appointment_cancelled_google: "Cancelada desde Google Calendar",
  appointment_updated_google: "Horario o datos actualizados desde Google",
};

const TASK_STATUS: Record<string, string> = { PENDING: "Pendiente", IN_PROGRESS: "En curso", DONE: "Completada", CANCELLED: "Cancelada" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-slate-900">{children}</dd>
    </div>
  );
}

const hidden = <span className="text-slate-500">Vinculado (sin acceso)</span>;

export default async function AppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await contactViewer(await requireAuth());
  const { id } = await params;
  let a: AppointmentDetail;
  try {
    a = await getAppointmentDetail(viewer, id);
  } catch (err) {
    if (err instanceof AgendaAccessError) notFound();
    throw err;
  }
  const lead = a.lead && a.lead !== "hidden" ? a.lead : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/admin/agenda" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-sky-700">
        <ArrowLeft className="size-4" /> Agenda
      </Link>

      <header className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={a.type} />
          <StatusBadge status={a.status} />
          <SyncBadge status={a.syncStatus} />
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-semibold text-slate-950 sm:text-2xl">{a.title}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {formatWeekdayDateTime(a.startsAt)} – {formatTime(a.endsAt)} <span className="text-slate-400">(hora de Buenos Aires)</span>
            </p>
          </div>
          {!isClosed(a.status) ? (
            <Link href={`/admin/agenda/${a.id}/editar`} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50">
              <Pencil className="size-4" /> Editar
            </Link>
          ) : null}
        </div>
        {a.syncStatus !== "LOCAL_ONLY" && a.syncStatus !== "SYNCED" ? (
          <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
            {SYNC_LABELS[a.syncStatus]}
            {a.syncError ? `: ${a.syncError}` : "."}
            {a.syncStatus === "NEEDS_RECONNECT" ? (
              <>
                {" "}
                <Link className="font-medium text-sky-700 underline" href="/admin/agenda/google">Revisar conexión</Link>
              </>
            ) : null}
          </p>
        ) : null}
        <AppointmentActions id={a.id} version={a.version} transitions={a.transitions} syncStatus={a.syncStatus} />
      </header>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="mb-1 font-semibold text-slate-900">Datos</h2>
        <dl className="divide-y divide-slate-100">
          <Row label="Responsable">{a.assigneeName}</Row>
          <Row label="Creada por">{`${a.createdBy} · ${formatDateTime(a.createdAt)}`}</Row>
          <Row label="Ubicación">{a.location || "—"}</Row>
          <Row label="Contacto">
            {a.contact === "hidden" ? hidden : a.contact ? <Link className="text-sky-700 hover:underline" href={`/admin/contacts/${a.contact.id}`}>{a.contact.label}</Link> : "Sin contacto (interna)"}
          </Row>
          <Row label="Oportunidad">
            {a.lead === "hidden" ? hidden : lead ? <Link className="text-sky-700 hover:underline" href={`/admin/leads/${lead.id}`}>{lead.label}</Link> : "—"}
          </Row>
          <Row label="Tarea">
            {a.task === "hidden" ? hidden : a.task ? `${a.task.title} (${TASK_STATUS[a.task.status] ?? a.task.status})` : "—"}
          </Row>
          <Row label="Observaciones">{a.notes ? <span className="whitespace-pre-line">{a.notes}</span> : "—"}</Row>
          {a.cancelSource === "GOOGLE" ? <Row label="Cancelación">Cancelada desde Google Calendar</Row> : null}
        </dl>
      </section>

      {a.status === "DONE" || a.status === "NO_SHOW" ? (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div>
            <h2 className="font-semibold text-slate-900">Resultado y próximo paso</h2>
            {a.outcomeBy && a.outcomeAt ? <p className="text-xs text-slate-500">Cargado por {a.outcomeBy} · {formatDateTime(a.outcomeAt)}</p> : null}
          </div>
          <OutcomeForm id={a.id} version={a.version} outcome={a.outcome} nextStep={a.nextStep} />
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="mb-3 font-semibold text-slate-900">Historial</h2>
        <ol className="space-y-3">
          {a.history.map((h) => (
            <li key={h.id} className="border-l-2 border-slate-200 pl-3 text-sm">
              <p className="font-medium text-slate-800">{HISTORY_LABELS[h.type] ?? h.type}</p>
              {h.description ? <p className="break-words text-slate-600">{h.description}</p> : null}
              <p className="text-xs text-slate-400">{[h.actor ?? "Sistema", formatDateTime(h.createdAt)].join(" · ")}</p>
            </li>
          ))}
          {!a.history.length ? <li className="text-sm text-slate-500">Sin movimientos.</li> : null}
        </ol>
      </section>
    </div>
  );
}
