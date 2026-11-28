import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";
import { AppointmentForm } from "@/features/agenda/appointment-form";
import { isClosed, KEEP_LINK, utcToZoned } from "@/features/agenda/domain";
import { requireAuth } from "@/lib/auth/require-auth";
import { AgendaAccessError } from "@/services/agenda";
import { appointmentFormOptions, getAppointmentDetail, type AppointmentDetail } from "@/services/agenda-queries";
import { contactViewer } from "@/services/contact-workspace";

export default async function EditAppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await contactViewer(await requireAuth());
  const { id } = await params;
  let a: AppointmentDetail;
  try {
    a = await getAppointmentDetail(viewer, id);
  } catch (err) {
    if (err instanceof AgendaAccessError) notFound();
    throw err;
  }
  if (isClosed(a.status)) redirect(`/admin/agenda/${a.id}`);

  const contact = a.contact && a.contact !== "hidden" ? a.contact : null;
  const options = await appointmentFormOptions(viewer, contact?.id ?? null);
  // Links the viewer cannot see (or that are no longer selectable) are kept as they are.
  const keep = (value: string, selectable: boolean) => (!value ? "" : selectable ? value : KEEP_LINK);
  const leadId = a.lead === "hidden" ? KEEP_LINK : a.lead ? keep(a.lead.id, options.leads.some((l) => l.id === (a.lead as { id: string }).id)) : "";
  const taskId = a.task === "hidden" ? KEEP_LINK : a.task ? keep(a.task.id, options.tasks.some((t) => t.id === (a.task as { id: string }).id)) : "";
  const start = utcToZoned(a.startsAt);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/admin/agenda/${a.id}`} className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-sky-700">
        <ArrowLeft className="size-4" /> Volver a la cita
      </Link>
      <PageHeader title="Editar cita" description={a.title} />
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <AppointmentForm
          mode="edit"
          appointmentId={a.id}
          version={a.version}
          cancelHref={`/admin/agenda/${a.id}`}
          canReassign={a.canReassign}
          options={{
            ...options,
            assignees: options.assignees.some((u) => u.id === a.assignedToId)
              ? options.assignees
              : [{ id: a.assignedToId, fullName: a.assigneeName }, ...options.assignees],
          }}
          initial={{
            type: a.type,
            title: a.title,
            date: start.date,
            startTime: start.time,
            endTime: utcToZoned(a.endsAt).time,
            location: a.location ?? "",
            notes: a.notes ?? "",
            assignedToId: a.assignedToId,
            contactId: a.contact === "hidden" ? KEEP_LINK : (contact?.id ?? ""),
            leadId,
            taskId,
          }}
        />
      </section>
    </div>
  );
}
