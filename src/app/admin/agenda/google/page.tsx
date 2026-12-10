import Link from "next/link";
import { ArrowLeft, CalendarCheck2, ShieldCheck } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { db } from "@/db";
import { GoogleConnectionButton } from "@/features/agenda/google-connection-panel";
import { RESULT_MESSAGES } from "@/features/agenda/ui";
import { readGoogleCalendarConfig } from "@/integrations/google-calendar/config";
import { requireAuth } from "@/lib/auth/require-auth";
import { formatDateTime } from "@/lib/datetime";
import { teamConnectionStatus } from "@/services/agenda-queries";
import { contactViewer } from "@/services/contact-workspace";
import { connectionView } from "@/services/google-calendar-connection";

const CONNECT_URL = "/api/integrations/google-calendar/connect";

const STATUS_TEXT = {
  NONE: { label: "Sin conectar", tone: "bg-slate-100 text-slate-700" },
  ACTIVE: { label: "Conectado", tone: "bg-emerald-100 text-emerald-800" },
  NEEDS_RECONNECT: { label: "Requiere reconexión", tone: "bg-orange-100 text-orange-800" },
  DISCONNECTED: { label: "Desconectado", tone: "bg-slate-100 text-slate-700" },
} as const;

function ConnectForm({ label, purpose, primary = true }: { label: string; purpose?: "disponibilidad"; primary?: boolean }) {
  return (
    <form method="post" action={CONNECT_URL}>
      {purpose ? <input type="hidden" name="proposito" value={purpose} /> : null}
      <button
        type="submit"
        className={
          primary
            ? "min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800"
            : "min-h-11 rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50"
        }
      >
        {label}
      </button>
    </form>
  );
}

export default async function GoogleCalendarPage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const viewer = await contactViewer(await requireAuth());
  const { resultado } = await searchParams;
  const configured = readGoogleCalendarConfig().ok;
  const [view, team] = await Promise.all([connectionView(db, viewer, configured), teamConnectionStatus(viewer)]);
  const result = resultado ? RESULT_MESSAGES[resultado] : undefined;
  const status = STATUS_TEXT[view.status];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/admin/agenda" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-sky-700">
        <ArrowLeft className="size-4" /> Agenda
      </Link>
      <PageHeader title="Google Calendar" description="Conexión personal e independiente del inicio de sesión del CRM." />

      {result ? (
        <p role="status" className={result.ok ? "rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" : "rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"}>
          {result.text}
        </p>
      ) : null}

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CalendarCheck2 className="size-6 text-sky-700" aria-hidden />
            <div>
              <p className="font-semibold text-slate-900">Tu calendario</p>
              <p className="text-sm text-slate-500">{view.email ?? "Ninguna cuenta de Google vinculada"}</p>
            </div>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span>
        </div>

        {!configured ? (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            Google Calendar todavía no está configurado en este servidor. La agenda funciona igual dentro del CRM.
          </p>
        ) : null}

        {view.status === "ACTIVE" ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Calendario «Opciones de Salud CRM»</dt>
              <dd className="text-slate-900">{view.calendarState === "OK" ? "Creado" : view.calendarState === "MISSING" ? "Fue eliminado en Google" : "Pendiente"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Última sincronización</dt>
              <dd className="text-slate-900">{view.lastSyncedAt ? formatDateTime(view.lastSyncedAt) : "Todavía no"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Cambios desde Google</dt>
              <dd className="text-slate-900">{view.pushActive ? "Aviso inmediato activo" : "Revisión periódica"}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Disponibilidad (libre/ocupado)</dt>
              <dd className="text-slate-900">{view.freeBusy ? "Compartida con el CRM" : "No compartida"}</dd>
            </div>
          </dl>
        ) : null}

        {view.lastError && view.status !== "DISCONNECTED" ? <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">Último aviso: {view.lastError}</p> : null}

        {configured ? (
          <div className="flex flex-wrap gap-3">
            {view.status === "NONE" || view.status === "DISCONNECTED" ? <ConnectForm label="Conectar Google Calendar" /> : null}
            {view.status === "NEEDS_RECONNECT" ? <ConnectForm label="Reconectar Google Calendar" /> : null}
            {view.status === "ACTIVE" && view.calendarState === "MISSING" ? <GoogleConnectionButton kind="recreate" label="Crear de nuevo «Opciones de Salud CRM»" /> : null}
            {view.status === "ACTIVE" && !view.freeBusy ? <ConnectForm label="Compartir mi disponibilidad" purpose="disponibilidad" primary={false} /> : null}
            {view.status === "ACTIVE" && view.freeBusy ? <GoogleConnectionButton kind="stopSharing" label="Dejar de compartir disponibilidad" /> : null}
            {view.status === "ACTIVE" || view.status === "NEEDS_RECONNECT" ? <GoogleConnectionButton kind="disconnect" label="Desconectar" tone="danger" /> : null}
          </div>
        ) : null}
      </section>

      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 sm:p-6">
        <p className="flex items-center gap-2 font-semibold text-slate-900">
          <ShieldCheck className="size-5 text-emerald-700" aria-hidden /> Qué hace y qué no hace el CRM con tu cuenta
        </p>
        <ul className="ml-5 list-disc space-y-1">
          <li>Crea un calendario secundario «Opciones de Salud CRM» y solo administra los eventos que crea ahí. No lee ni modifica tus otros calendarios.</li>
          <li>Copia únicamente las citas confirmadas: título, horario, ubicación, tipo y un enlace al CRM que requiere iniciar sesión. No copia observaciones, documentos, comisiones ni conversaciones.</li>
          <li>No invita a nadie ni envía mensajes. Los eventos personales no se importan al CRM.</li>
          <li>Si cambiás en Google el horario, el título o la ubicación de una cita confirmada, o la eliminás, el CRM lo registra. El resto de los datos solo se cambia desde el CRM.</li>
          <li>
            Al cambiar la cita, el CRM actualiza solo título, horario, ubicación y su línea «Tipo · Estado» de la descripción. Se conservan tus recordatorios, los
            invitados que agregues vos, tus notas en la descripción y el color. El CRM nunca agrega invitados ni avisa a los invitados de tus cambios.
          </li>
          <li>La disponibilidad es opcional: el CRM consulta solo si estás libre u ocupado, sin ver los eventos.</li>
          <li>Desconectar revoca el acceso y conserva todo el historial del CRM.</li>
        </ul>
      </section>

      {team.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="mb-3 font-semibold text-slate-900">Equipo</h2>
          <p className="mb-3 text-xs text-slate-500">Solo el estado de la conexión. Coordinación no accede a calendarios personales.</p>
          <ul className="divide-y divide-slate-100">
            {team.map((m) => {
              const s = STATUS_TEXT[(m.status ?? "NONE") as keyof typeof STATUS_TEXT];
              return (
                <li key={m.userId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-slate-800">{m.fullName}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${s.tone}`}>{s.label}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
