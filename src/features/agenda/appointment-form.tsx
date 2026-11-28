"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { saveAppointment } from "./actions";
import { APPOINTMENT_TYPES, KEEP_LINK, TYPE_LABELS, type AppointmentType } from "./domain";

export type AppointmentFormOptions = {
  assignees: { id: string; fullName: string }[];
  contact: { id: string; label: string } | null;
  leads: { id: string; label: string }[];
  tasks: { id: string; label: string; leadId: string | null }[];
};

export type AppointmentFormValues = {
  type: AppointmentType;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  notes: string;
  assignedToId: string;
  contactId: string;
  leadId: string;
  taskId: string;
};

const field = "min-h-11 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-500";

export function AppointmentForm({
  mode,
  appointmentId,
  version,
  requestId,
  initial,
  options,
  canReassign,
  cancelHref,
}: {
  mode: "create" | "edit";
  appointmentId?: string;
  version?: number;
  requestId?: string;
  initial: AppointmentFormValues;
  options: AppointmentFormOptions;
  canReassign: boolean;
  cancelHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [type, setType] = useState<AppointmentType>(initial.type);
  const [leadId, setLeadId] = useState(initial.leadId);
  function changeLead(next: string) {
    setLeadId(next);
  }
  const hiddenContact = initial.contactId === KEEP_LINK;
  const hiddenLead = initial.leadId === KEEP_LINK;
  const hiddenTask = initial.taskId === KEEP_LINK;
  const tasks = options.tasks.filter((t) => !leadId || leadId === KEEP_LINK || !t.leadId || t.leadId === leadId);

  function submit(form: FormData) {
    setError("");
    const value = (key: string) => String(form.get(key) ?? "");
    start(async () => {
      try {
        const result = await saveAppointment({
          ...(mode === "edit" ? { id: appointmentId, version } : { requestId }),
          type: value("type"),
          title: value("title"),
          date: value("date"),
          startTime: value("startTime"),
          endTime: value("endTime"),
          location: value("location"),
          notes: value("notes"),
          assignedToId: value("assignedToId"),
          contactId: value("contactId"),
          leadId: value("leadId"),
          taskId: value("taskId"),
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.push(`/admin/agenda/${result.id}`);
        router.refresh();
      } catch {
        setError("No se pudo guardar. Revisá la conexión y reintentá: no se duplicará la cita.");
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      className="space-y-5"
    >
      <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Tipo *</span>
          <select className={field} name="type" value={type} onChange={(e) => setType(e.target.value as AppointmentType)} required>
            {APPOINTMENT_TYPES.map((t) => (
              <option key={t} value={t}>{TYPE_LABELS[t]}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Título *</span>
          <input className={field} name="title" defaultValue={initial.title} maxLength={160} required placeholder="Ej.: Llamada para revisar la cotización" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Fecha *</span>
          <input className={field} type="date" name="date" defaultValue={initial.date} required />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Inicio *</span>
            <input className={field} type="time" name="startTime" defaultValue={initial.startTime} step={300} required />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Fin *</span>
            <input className={field} type="time" name="endTime" defaultValue={initial.endTime} step={300} required />
          </label>
        </div>
        <label className="space-y-1 text-sm sm:col-span-2">
          <span className="font-medium text-slate-700">Ubicación</span>
          <input className={field} name="location" defaultValue={initial.location} maxLength={300} placeholder="Dirección o «Videollamada»" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Responsable *</span>
          {canReassign ? (
            <select className={field} name="assignedToId" defaultValue={initial.assignedToId} required>
              {options.assignees.map((u) => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </select>
          ) : (
            <>
              <input type="hidden" name="assignedToId" value={initial.assignedToId} />
              <input className={field} disabled value={options.assignees.find((u) => u.id === initial.assignedToId)?.fullName ?? "Vos"} />
            </>
          )}
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Contacto</span>
          <input type="hidden" name="contactId" value={initial.contactId} />
          <input className={field} disabled value={hiddenContact ? "Contacto vinculado (sin acceso, se conserva)" : (options.contact?.label ?? "Sin contacto (reunión interna)")} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Oportunidad</span>
          {hiddenLead ? (
            <>
              <input type="hidden" name="leadId" value={KEEP_LINK} />
              <input className={field} disabled value="Oportunidad vinculada (sin acceso, se conserva)" />
            </>
          ) : (
            <select className={field} name="leadId" value={leadId} onChange={(e) => changeLead(e.target.value)} disabled={!options.contact}>
              <option value="">Sin oportunidad</option>
              {options.leads.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          )}
        </label>
        <label className="space-y-1 text-sm sm:col-span-2">
          <span className="font-medium text-slate-700">Tarea relacionada (opcional)</span>
          {hiddenTask ? (
            <>
              <input type="hidden" name="taskId" value={KEEP_LINK} />
              <input className={field} disabled value="Tarea vinculada (sin acceso, se conserva)" />
            </>
          ) : (
            <select className={field} name="taskId" defaultValue={initial.taskId} disabled={!tasks.length}>
              <option value="">Sin tarea</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          )}
          <span className="block text-xs text-slate-500">Vincular no completa ni duplica la tarea.</span>
        </label>
        <label className="space-y-1 text-sm sm:col-span-2">
          <span className="font-medium text-slate-700">Observaciones internas</span>
          <textarea className={field} name="notes" defaultValue={initial.notes} maxLength={4000} rows={3} />
          <span className="block text-xs text-slate-500">Solo en el CRM: nunca se copian a Google Calendar.</span>
        </label>
      </fieldset>
      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        {mode === "create"
          ? "La cita se crea como Propuesta y queda solo en el CRM. Al confirmarla se copia al Google Calendar del responsable (si lo conectó). No se envían invitaciones ni mensajes al cliente."
          : "Si la cita está confirmada, el cambio se refleja en el Google Calendar del responsable. No se envían invitaciones ni mensajes al cliente."}
      </p>
      {error ? <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <a href={cancelHref} className="inline-flex min-h-11 items-center justify-center rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50">Cancelar</a>
        <button type="submit" disabled={pending} className="min-h-11 rounded-md bg-sky-700 px-5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
          {pending ? "Guardando…" : mode === "create" ? "Crear cita propuesta" : "Guardar cambios"}
        </button>
      </div>
    </form>
  );
}
