import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { Phone, Mail, ArrowLeft, Target, MessageCircle, FileText, CalendarDays, ArrowUpRight } from "lucide-react";
import { requireAuth } from "@/lib/auth/require-auth";
import { canManageLeads, canViewAllLeads } from "@/lib/auth/policies";
import { contactViewer, contactOverview, listContactDocuments, ContactAccessError } from "@/services/contact-workspace";
import { displayName, displayPhone } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { DocumentForm } from "@/features/contacts/record-forms";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { LinkedAppointments } from "@/features/agenda/linked-appointments";
import { listLinkedAppointments } from "@/services/agenda-queries";
import { getStageLabels } from "@/services/stage-labels";
import { db } from "@/db";
import { ContactTagsEditor } from "@/features/contact-tags/contact-tags-editor";
import { listTagCatalog, listTagsForContacts } from "@/services/contact-tags";

const tabs = { resumen: "Resumen", oportunidades: "Oportunidades", agenda: "Agenda", conversaciones: "Conversaciones", documentos: "Documentos" };
const panel = "rounded-xl border border-slate-200 bg-white p-5 sm:p-6";
function Empty({ children }: { children: React.ReactNode }) { return <p className="rounded-lg bg-slate-50 p-6 text-sm text-slate-500">{children}</p>; }

export default async function ContactPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const viewer = await contactViewer(await requireAuth());
  const { id } = await params;
  const requested = (await searchParams).tab;
  const tab = requested && requested in tabs ? requested as keyof typeof tabs : "resumen";
  const data = await contactOverview(viewer, id).catch(err => { if (err instanceof ContactAccessError) notFound(); throw err; });
  const { contact, opportunities, chats, recentNotes, upcoming } = data;
  const [stageLabels, tagCatalog, tagMap] = await Promise.all([
    getStageLabels(db, viewer.organizationId),
    listTagCatalog(db, viewer.organizationId),
    listTagsForContacts(db, viewer.organizationId, [id]),
  ]);
  const contactTagList = tagMap.get(id) ?? [];
  const documents = tab === "documentos" ? await listContactDocuments(viewer, id) : [];
  const agenda = tab === "agenda" ? await listLinkedAppointments(viewer, { contactId: id }) : null;
  const name = displayName(contact.firstName, contact.lastName);
  const opportunityLabel = (o: (typeof opportunities)[number]) =>
    [stageLabels[o.stage], o.quotedProvider, summarizeFamilyGroup(o.familyGroup ?? []) || null].filter(Boolean).join(" · ");
  const formProps = { contactId: id, requestId: randomUUID(), opportunities: opportunities.map(o => ({ id: o.id, label: `${opportunityLabel(o)} · ${o.id.slice(0, 8)}` })), allowGeneral: canViewAllLeads(viewer.role) };
  const opportunityCards = <div className="grid gap-3">{opportunities.map(o => <Link href={`/admin/leads/${o.id}`} key={o.id} className="rounded-xl border border-slate-200 p-4 transition hover:border-teal-300 hover:bg-teal-50/40">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">{o.quotedProvider ?? "Sin cotizar"}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">{stageLabels[o.stage]}</span></div>
    <h3 className="mt-3 font-semibold text-slate-800">{summarizeFamilyGroup(o.familyGroup ?? []) || `Oportunidad ${o.id.slice(0, 8)}`}</h3>
    <p className="mt-1 text-sm text-slate-500">{o.assignee || "Sin vendedor asignado"} · {formatDate(o.createdAt)}{o.enrollmentDate ? ` · Alta ${o.enrollmentDate.split("-").reverse().join("/")}` : ""}</p>
    <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-teal-700">Ver seguimiento <ArrowUpRight className="size-4" /></span>
  </Link>)}{!opportunities.length && <Empty>No hay oportunidades visibles para este contacto.</Empty>}</div>;
  return <div className="mx-auto max-w-7xl space-y-5">
    <Link href="/admin/contacts" className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-teal-700"><ArrowLeft className="size-4" /> Contactos</Link>
    <header className={`${panel} border-t-4 border-t-teal-600`}>
      <div className="flex flex-wrap items-center justify-between gap-5"><div className="flex min-w-0 items-center gap-4"><span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-teal-100 text-xl font-semibold text-teal-800">{name.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Ficha de contacto</p><h1 className="mt-1 break-words text-2xl font-bold text-slate-900">{name}</h1><p className="mt-1 text-sm text-slate-500">Una persona, toda su relación con Opciones de Salud.</p></div></div>
      <div className="flex flex-wrap gap-2"><a className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white" href={`https://wa.me/${contact.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" /> WhatsApp</a><a className="rounded-lg border px-3 py-2.5 text-sm" href={`tel:${contact.phone}`}>Llamar</a>{contact.email && <a className="rounded-lg border px-3 py-2.5 text-sm" href={`mailto:${contact.email}`}>Email</a>}</div></div>
    </header>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-4"><section className={panel}><h2 className="mb-5 font-semibold text-slate-900">Datos del contacto</h2><dl className="space-y-5 text-sm"><div><dt className="mb-1 flex items-center gap-2 text-slate-500"><Phone className="size-4" /> Teléfono</dt><dd className="break-all font-medium">{displayPhone(contact.phone)}</dd></div><div><dt className="mb-1 flex items-center gap-2 text-slate-500"><Mail className="size-4" /> Email</dt><dd className="break-all">{contact.email || "Sin registrar"}</dd></div><div><dt className="mb-1 text-slate-500">Contacto desde</dt><dd>{formatDate(contact.createdAt)}</dd></div></dl></section>
        <ContactTagsEditor contactId={id} canEdit={canManageLeads(viewer.role)} assigned={contactTagList.map(t => ({ id: t.id, name: t.name, color: t.color, groupName: t.groupName }))}
          groups={tagCatalog.map(g => ({ id: g.id, name: g.name, isExclusive: g.isExclusive, tags: g.tags.map(t => ({ id: t.id, name: t.name, color: t.color, isActive: t.isActive })) }))} />
        <section className="rounded-xl bg-teal-800 p-5 text-white"><p className="text-sm text-teal-100">Relación comercial visible</p><p className="mt-2 text-3xl font-semibold">{opportunities.length}</p><p className="text-sm text-teal-100">oportunidades registradas</p><p className="mt-4 border-t border-white/20 pt-3 text-xs text-teal-100">El vendedor se define en cada oportunidad.</p></section>
      </aside>
      <div className="min-w-0 space-y-5"><nav aria-label="Secciones del contacto" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5">{Object.entries(tabs).map(([key, label]) => <Link key={key} href={`/admin/contacts/${id}?tab=${key}`} aria-current={tab === key ? "page" : undefined} className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-medium ${tab === key ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-50"}`}>{label}</Link>)}</nav>
        {tab === "resumen" && <>
          <section className={panel}><h2 className="mb-4 flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-amber-600" /> Próximos pasos</h2>{upcoming.length ? <ul className="divide-y divide-slate-100">{upcoming.map(t => <li key={t.id} className="py-3"><Link className="font-medium text-slate-800 hover:text-teal-700" href={`/admin/leads/${t.leadId}`}>{t.title}</Link><p className="mt-1 text-xs text-slate-500">{t.dueAt ? formatDateTime(t.dueAt) : "Sin fecha programada"}</p></li>)}</ul> : <Empty>No hay tareas pendientes visibles para este contacto.</Empty>}</section>
          <section className={panel}><h2 className="mb-4 flex items-center gap-2 font-semibold"><Target className="size-5 text-teal-600" /> Oportunidades</h2>{opportunityCards}</section>
          <section className={panel}><h2 className="mb-4 font-semibold">Notas recientes de oportunidades</h2>{recentNotes.length ? recentNotes.map(n => <article key={n.id} className="border-l-2 border-teal-200 py-2 pl-4"><p className="whitespace-pre-wrap break-words text-sm">{n.body}</p><Link className="text-xs text-teal-700" href={`/admin/leads/${n.leadId}`}>{formatDateTime(n.createdAt)} · Ver oportunidad</Link></article>) : <Empty>Las notas de seguimiento aparecerán acá.</Empty>}</section>
        </>}
        {tab === "oportunidades" && <section className={panel}><h2 className="mb-4 text-lg font-semibold">Oportunidades del contacto</h2>{opportunityCards}</section>}
        {agenda && <LinkedAppointments upcoming={agenda.upcoming} past={agenda.past} newHref={`/admin/agenda/nueva?contacto=${id}`} />}
        {tab === "conversaciones" && <section className={panel}><h2 className="font-semibold">Historial de conversaciones</h2><p className="mb-5 mt-2 text-sm text-slate-500">Conversaciones registradas. Abrí una para consultar sus mensajes.</p>{chats.map(c => <Link key={c.id} href={`/admin/inbox?conversation=${c.id}`} className="mb-3 block rounded-xl border p-4 hover:bg-teal-50"><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 font-medium"><MessageCircle className="size-4 text-teal-600" /> WhatsApp</span><span className="text-xs text-slate-500">{c.at ? formatDateTime(c.at) : "Sin mensajes"}</span></div><p className="mt-2 line-clamp-2 break-words text-sm text-slate-600">{c.preview || "Abrir conversación"}</p></Link>)}{!chats.length && <Empty>No hay conversaciones registradas a las que tengas acceso.</Empty>}</section>}
        {tab === "documentos" && <><section className={panel}><h2 className="mb-4 flex items-center gap-2 font-semibold"><FileText className="size-5 text-teal-600" /> Documentación del cliente</h2><p className="mb-3 text-xs text-slate-500">DNI, recibos, constancias y formularios para el alta. Privado: solo el equipo con acceso a la oportunidad.</p>{documents.map(d => <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-4"><div className="min-w-0"><p className="break-all font-medium">{d.name}</p><p className="mt-1 text-xs text-slate-500">{d.category} · {Math.ceil(d.size / 1024)} KB · {formatDate(d.createdAt)} · {d.author}</p></div><a className="rounded-lg border px-3 py-2 text-sm font-medium text-teal-700" href={withBase(`/admin/contacts/${id}/documents/${d.id}`)}>Descargar</a></div>)}{!documents.length && <Empty>Todavía no hay archivos visibles para este contacto.</Empty>}</section><DocumentForm {...formProps} /></>}
      </div>
    </div>
  </div>;
}
