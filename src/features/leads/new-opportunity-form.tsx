"use client";

import Link from "next/link";
import { useActionState } from "react";

import { INCOME_TYPE_LABELS, INCOME_TYPES_LIST } from "@/types";
import { saveNewOpportunity, type NewOpportunityState } from "./new-opportunity-actions";

const field = "mt-1 block w-full rounded-md border bg-background px-3 py-2 min-h-11";

export function NewOpportunityForm({
  requestId,
  assignees,
  providers,
}: {
  requestId: string;
  assignees: { id: string; fullName: string }[];
  providers: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(saveNewOpportunity, {} as NewOpportunityState);
  if (state.leadId) {
    return (
      <div role="status" className="space-y-4 rounded-lg border bg-white p-6">
        <p>Oportunidad guardada.</p>
        <Link className="font-medium text-brand underline" href={`/admin/leads/${state.leadId}`}>
          Abrir oportunidad
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="max-w-2xl space-y-4 rounded-lg border bg-white p-5">
      <input type="hidden" name="requestId" value={requestId} />
      <p className="text-sm text-muted-foreground">
        Si el teléfono ya existe, se reutiliza el contacto sin reemplazar sus datos. Las edades del resto del grupo
        familiar se cargan después en la ficha.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Nombre
          <input className={field} name="firstName" required maxLength={100} />
        </label>
        <label className="text-sm font-medium">
          Apellido
          <input className={field} name="lastName" maxLength={100} />
        </label>
        <label className="text-sm font-medium">
          Teléfono
          <input className={field} name="phone" type="tel" required maxLength={60} placeholder="11 5555 5555" />
        </label>
        <label className="text-sm font-medium">
          Email
          <input className={field} name="email" type="email" maxLength={254} />
        </label>
        <label className="text-sm font-medium">
          Edad del titular
          <input type="hidden" name="family_relation_0" value="TITULAR" />
          <input className={field} name="family_age_0" type="number" min={0} max={110} inputMode="numeric" />
        </label>
        <label className="text-sm font-medium">
          Tipo de ingreso
          <select className={field} name="incomeType" defaultValue="">
            <option value="">Sin definir</option>
            {INCOME_TYPES_LIST.map((t) => (
              <option key={t} value={t}>
                {INCOME_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Zona / localidad
          <input className={field} name="zone" maxLength={80} />
        </label>
        <label className="text-sm font-medium">
          Prepaga de interés
          <select className={field} name="interestedProviderId" defaultValue="">
            <option value="">Sin preferencia</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Vendedor
          <select className={field} name="assigneeId" defaultValue="">
            <option value="">Sin asignar</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Origen
          <select className={field} name="source" defaultValue="manual">
            <option value="manual">Carga manual</option>
            <option value="referral">Referido</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="meta_ads">Meta Ads</option>
            <option value="quote_form">Formulario web</option>
            <option value="other">Otro</option>
          </select>
        </label>
      </div>
      <label className="block text-sm font-medium">
        Observaciones
        <textarea className={field} name="observations" maxLength={2000} />
      </label>
      {state.error && (
        <p role="alert" className="text-red-700">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button disabled={pending} className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">
          {pending ? "Guardando…" : "Crear oportunidad"}
        </button>
        <Link href="/admin/leads">Volver al listado</Link>
      </div>
    </form>
  );
}
