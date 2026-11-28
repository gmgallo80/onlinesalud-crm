"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { formatTime } from "@/lib/datetime";

import { getAvailability, retrySync, saveOutcome, setAppointmentStatus, type AvailabilityView } from "./actions";
import { STATUS_LABELS, TYPE_LABELS, type AppointmentStatus, type AppointmentType, type SyncStatus } from "./domain";

const GOOGLE_TEXT: Record<string, { tone: string; text: string }> = {
  FREE: { tone: "text-emerald-700", text: "Google Calendar: Libre en ese horario." },
  BUSY: { tone: "text-amber-700", text: "Google Calendar: Ocupado en parte de ese horario (no se muestran detalles)." },
  UNKNOWN: { tone: "text-slate-600", text: "Google Calendar: No pudimos consultar la disponibilidad." },
  NOT_SHARED: { tone: "text-slate-600", text: "Google Calendar: el responsable no compartió su disponibilidad con el CRM." },
  NOT_CONNECTED: { tone: "text-slate-600", text: "Google Calendar: el responsable no tiene la cuenta conectada." },
  NOT_CONFIGURED: { tone: "text-slate-600", text: "Google Calendar no está configurado en este servidor." },
};

const ACTION_LABELS: Partial<Record<AppointmentStatus, string>> = {
  CONFIRMED: "Confirmar",
  DONE: "Marcar realizada",
  NO_SHOW: "Marcar ausente",
  CANCELLED: "Cancelar cita",
};

const time = formatTime;

export function AppointmentActions({
  id,
  version,
  transitions,
  syncStatus,
}: {
  id: string;
  version: number;
  transitions: AppointmentStatus[];
  syncStatus: SyncStatus;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [availability, setAvailability] = useState<AvailabilityView | null>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError("");
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? "No se pudo completar la acción.");
        else {
          setAvailability(null);
          router.refresh();
        }
      } catch {
        setError("No se pudo completar la acción. Reintentá.");
      }
    });
  }

  function change(status: AppointmentStatus) {
    if (status === "CANCELLED" && !window.confirm("¿Cancelar la cita? El historial se conserva y, si está en Google Calendar, se elimina el evento.")) return;
    run(() => setAppointmentStatus({ id, status, version }));
  }

  function check() {
    setError("");
    start(async () => {
      try {
        setAvailability(await getAvailability(id));
      } catch {
        setAvailability({ ok: false, error: "No pudimos consultar la disponibilidad." });
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {transitions.map((s) =>
          s === "CONFIRMED" && !availability ? (
            <button key={s} type="button" disabled={pending} onClick={check} className="min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
              Confirmar…
            </button>
          ) : s === "CONFIRMED" ? null : (
            <button
              key={s}
              type="button"
              disabled={pending}
              onClick={() => change(s)}
              className={s === "CANCELLED" ? "min-h-11 rounded-md border border-rose-200 px-4 text-sm font-medium text-rose-700 hover:bg-rose-50" : "min-h-11 rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50"}
            >
              {ACTION_LABELS[s]}
            </button>
          )
        )}
        {syncStatus === "ERROR" || syncStatus === "UNSUPPORTED" ? (
          <button type="button" disabled={pending} onClick={() => run(() => retrySync(id))} className="min-h-11 rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50">
            {syncStatus === "UNSUPPORTED" ? "Restaurar en Google desde el CRM" : "Reintentar sincronización"}
          </button>
        ) : null}
      </div>
      {availability ? (
        <div className="space-y-3 rounded-lg border border-sky-200 bg-sky-50/60 p-4 text-sm">
          <p className="font-semibold text-slate-900">Antes de confirmar</p>
          {availability.ok ? (
            <>
              {availability.overlaps?.length ? (
                <div className="text-amber-800">
                  <p>El responsable tiene {availability.overlaps.length} cita(s) del CRM que se superponen:</p>
                  <ul className="ml-5 list-disc">
                    {availability.overlaps.map((o) => (
                      <li key={o.id}>
                        {TYPE_LABELS[o.type as AppointmentType]} {STATUS_LABELS[o.status as AppointmentStatus].toLowerCase()} · {time(o.startsAt)}–{time(o.endsAt)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-emerald-700">Sin otras citas del CRM en ese horario.</p>
              )}
              <p className={GOOGLE_TEXT[availability.google ?? "UNKNOWN"].tone}>{GOOGLE_TEXT[availability.google ?? "UNKNOWN"].text}</p>
            </>
          ) : (
            <p className="text-slate-600">{availability.error ?? "No pudimos consultar la disponibilidad."}</p>
          )}
          <p className="text-xs text-slate-500">Es un aviso, no una reserva: no bloquea el horario ni confirma la asistencia de nadie. Confirmar no envía invitaciones ni mensajes.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => change("CONFIRMED")} className="min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
              {pending ? "Confirmando…" : "Confirmar cita"}
            </button>
            <button type="button" disabled={pending} onClick={() => setAvailability(null)} className="min-h-11 rounded-md border border-slate-200 bg-white px-4 text-sm">
              Volver
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
    </div>
  );
}

export function OutcomeForm({ id, version, outcome, nextStep }: { id: string; version: number; outcome: string | null; nextStep: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState("");
  const field = "min-h-11 w-full rounded-md border border-slate-200 bg-white p-2 text-sm";
  function submit(form: FormData) {
    start(async () => {
      try {
        const r = await saveOutcome({ id, version, outcome: String(form.get("outcome") ?? ""), nextStep: String(form.get("nextStep") ?? "") });
        setNotice(r.ok ? "Resultado guardado." : r.error);
        if (r.ok) router.refresh();
      } catch {
        setNotice("No se pudo guardar. Reintentá.");
      }
    });
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      className="space-y-3"
    >
      <fieldset disabled={pending} className="space-y-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Resultado *</span>
          <textarea className={field} name="outcome" rows={3} maxLength={2000} required defaultValue={outcome ?? ""} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Próximo paso</span>
          <textarea className={field} name="nextStep" rows={2} maxLength={1000} defaultValue={nextStep ?? ""} />
        </label>
        <button type="submit" className="min-h-11 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {pending ? "Guardando…" : outcome ? "Actualizar resultado" : "Guardar resultado"}
        </button>
      </fieldset>
      {notice ? <p role="status" className="text-sm text-slate-600">{notice}</p> : null}
    </form>
  );
}
