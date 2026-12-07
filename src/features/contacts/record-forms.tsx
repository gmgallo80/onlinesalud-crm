"use client";

import { withBase } from "@/lib/base-path";import { useState } from "react";
import { useRouter } from "next/navigation";
import { DOCUMENT_CATEGORIES } from "./document-categories";

type Props = { contactId: string; requestId: string; opportunities: { id: string; label: string }[]; allowGeneral: boolean };
const field = "mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm";
function OpportunitySelect({ opportunities, allowGeneral }: Pick<Props, "opportunities" | "allowGeneral">) {
  return <label className="block text-sm font-medium">Oportunidad<select required={!allowGeneral} name="leadId" className={field}><option value="">{allowGeneral ? "Documentación general del contacto" : "Seleccioná una oportunidad"}</option>{opportunities.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>;
}
export function DocumentForm({ contactId, requestId, opportunities, allowGeneral }: Props) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  return <details className="rounded-xl border border-slate-200 bg-white p-5"><summary className="cursor-pointer font-semibold text-sky-800">+ Subir documentación</summary>
    <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={async e => {
      e.preventDefault(); if (pending) return; const form = e.currentTarget; setPending(true); setMessage("");
      try { const response = await fetch(withBase(`/admin/contacts/${contactId}/documents`), { method: "POST", body: new FormData(form) });
        const result = await response.json(); setMessage(result.message); if (response.ok) { form.reset(); router.refresh(); }
      } catch { setMessage("No se pudo subir el archivo. Volvé a intentar."); } finally { setPending(false); }
    }}>
      <input type="hidden" name="requestId" value={requestId} />
      <OpportunitySelect opportunities={opportunities} allowGeneral={allowGeneral} />
      <label className="text-sm font-medium">Categoría<select name="category" className={field}>{DOCUMENT_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
      <label className="text-sm font-medium sm:col-span-2">Archivo privado<input required name="file" type="file" accept="application/pdf,image/jpeg,image/png" className={field} /><span className="mt-2 block text-xs text-slate-500">PDF, JPG o PNG · Hasta 5 MB. Acceso restringido al equipo autorizado.</span></label>
      <button disabled={pending || (!allowGeneral && !opportunities.length)} className="rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Subiendo…" : "Subir archivo"}</button>
      {message && <p role="status" className="text-sm">{message}</p>}
    </form></details>;
}
