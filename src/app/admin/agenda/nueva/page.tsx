import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, Search } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { AppointmentForm } from "@/features/agenda/appointment-form";
import { isIsoDate, zonedToday } from "@/features/agenda/domain";
import { requireAuth } from "@/lib/auth/require-auth";
import { displayName, displayPhone } from "@/lib/utils";
import { managesAllAppointments } from "@/services/agenda";
import { appointmentFormOptions, type FormOptions } from "@/services/agenda-queries";
import { ContactAccessError, contactViewer, leadScope, listContacts, UUID } from "@/services/contact-workspace";
import { canAssignTaskToOthers } from "@/lib/auth/policies";

type Search = { contacto?: string; oportunidad?: string; q?: string; fecha?: string; sin_contacto?: string };

export default async function NewAppointmentPage({ searchParams }: { searchParams: Promise<Search> }) {
  const viewer = await contactViewer(await requireAuth());
  const params = await searchParams;
  let contactId = params.contacto && UUID.test(params.contacto) ? params.contacto : null;
  let leadId: string | null = null;
  if (params.oportunidad && UUID.test(params.oportunidad)) {
    const [lead] = await db
      .select({ id: leads.id, contactId: leads.contactId })
      .from(leads)
      .where(and(eq(leads.id, params.oportunidad), leadScope(viewer)));
    if (lead && (!contactId || lead.contactId === contactId)) {
      [contactId, leadId] = [lead.contactId, lead.id];
    }
  }

  let options: FormOptions | null = null;
  let denied = false;
  if (contactId || params.sin_contacto) {
    try {
      options = await appointmentFormOptions(viewer, contactId);
    } catch (err) {
      if (!(err instanceof ContactAccessError)) throw err;
      denied = true;
    }
  }
  const back = leadId ? `/admin/leads/${leadId}` : contactId ? `/admin/contacts/${contactId}?tab=agenda` : "/admin/agenda";
  const results = !options && !denied ? await listContacts(viewer, params.q ?? "", 1) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={back} className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-sky-700">
        <ArrowLeft className="size-4" /> Volver
      </Link>
      <PageHeader title="Nueva cita" description="Se crea como Propuesta. Al confirmarla se copia a Google Calendar. No se envían invitaciones ni mensajes al cliente." />
      {denied ? <p className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">No tenés acceso a ese contacto.</p> : null}
      {options ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <AppointmentForm
            mode="create"
            requestId={randomUUID()}
            cancelHref={back}
            canReassign={canAssignTaskToOthers(viewer.role)}
            options={options}
            initial={{
              type: contactId ? "CALL" : "MEETING",
              title: "",
              date: isIsoDate(params.fecha) ? params.fecha : zonedToday(new Date()),
              startTime: "10:00",
              endTime: "11:00",
              location: "",
              notes: "",
              assignedToId: viewer.id,
              contactId: contactId ?? "",
              leadId: leadId ?? (options.leads.length === 1 ? options.leads[0].id : ""),
              taskId: "",
            }}
          />
        </section>
      ) : null}
      {results ? (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div>
            <h2 className="font-semibold text-slate-900">¿Con quién es la cita?</h2>
            <p className="text-sm text-slate-500">
              Elegí un contacto {managesAllAppointments(viewer) ? "" : "de tus oportunidades "}o creá una reunión interna sin contacto.
            </p>
          </div>
          <form className="flex gap-2" action={withBase("/admin/agenda/nueva")}>
            <input name="q" defaultValue={params.q ?? ""} placeholder="Nombre, teléfono o email" className="min-h-11 w-full rounded-md border border-slate-200 px-3 text-sm" />
            <button className="inline-flex min-h-11 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white" type="submit">
              <Search className="size-4" /> Buscar
            </button>
          </form>
          <ul className="divide-y divide-slate-100">
            {results.rows.slice(0, 10).map((c) => (
              <li key={c.id}>
                <Link href={`/admin/agenda/nueva?contacto=${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-sky-700">
                  <span className="font-medium">{displayName(c.firstName, c.lastName)}</span>
                  <span className="text-sm text-slate-500">{displayPhone(c.phone)}</span>
                </Link>
              </li>
            ))}
            {!results.rows.length ? <li className="py-3 text-sm text-slate-500">No hay contactos visibles con esa búsqueda.</li> : null}
          </ul>
          <Link href="/admin/agenda/nueva?sin_contacto=1" className="inline-flex min-h-11 items-center rounded-md border border-slate-200 px-4 text-sm font-medium hover:bg-slate-50">
            Reunión o llamada interna sin contacto
          </Link>
        </section>
      ) : null}
    </div>
  );
}
