"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { disconnectCalendar, recreateCalendar, stopSharingAvailability, type ActionResult } from "./actions";

type Kind = "disconnect" | "recreate" | "stopSharing";

const RUN: Record<Kind, () => Promise<ActionResult>> = {
  disconnect: disconnectCalendar,
  recreate: recreateCalendar,
  stopSharing: stopSharingAvailability,
};

const CONFIRM: Partial<Record<Kind, string>> = {
  disconnect:
    "¿Desconectar Google Calendar? Se revoca el acceso del CRM. Las citas y su historial se conservan en el CRM; los eventos ya copiados quedan en tu calendario «Opciones de Salud CRM» y dejan de actualizarse.",
  recreate: "¿Crear de nuevo el calendario «Opciones de Salud CRM»? Las citas confirmadas próximas se volverán a copiar.",
};

const DONE: Record<Kind, string> = {
  disconnect: "Google Calendar desconectado. El historial del CRM no se modificó.",
  recreate: "Calendario «Opciones de Salud CRM» creado. Las citas confirmadas se están copiando.",
  stopSharing: "El CRM ya no consultará tu disponibilidad.",
};

export function GoogleConnectionButton({ kind, label, tone = "neutral" }: { kind: Kind; label: string; tone?: "neutral" | "danger" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  function click() {
    const question = CONFIRM[kind];
    if (question && !window.confirm(question)) return;
    start(async () => {
      try {
        const r = await RUN[kind]();
        setNotice(r.ok ? { ok: true, text: DONE[kind] } : { ok: false, text: r.error });
        router.refresh();
      } catch {
        setNotice({ ok: false, text: "No se pudo completar la acción. Reintentá." });
      }
    });
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={click}
        disabled={pending}
        className={
          tone === "danger"
            ? "min-h-11 rounded-md border border-rose-200 px-4 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
            : "min-h-11 rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50 disabled:opacity-60"
        }
      >
        {pending ? "Procesando…" : label}
      </button>
      {notice ? <p role="status" className={notice.ok ? "text-sm text-emerald-700" : "text-sm text-rose-700"}>{notice.text}</p> : null}
    </div>
  );
}
