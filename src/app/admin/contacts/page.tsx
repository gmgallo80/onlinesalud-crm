import Link from "next/link";
import { ContactRound, Search, ArrowUpRight } from "lucide-react";
import { requireAuth } from "@/lib/auth/require-auth";
import { contactViewer, listContacts } from "@/services/contact-workspace";
import { displayName, displayPhone } from "@/lib/utils";
import { formatDate } from "@/lib/datetime";
import { PageHeader } from "@/components/admin/page-header";
import { canAssignLead } from "@/lib/auth/policies";
import { db, isDbConfigured } from "@/db";
import { TagChip } from "@/features/contact-tags/tag-chip";
import { listTagCatalog, listTagsForContacts } from "@/services/contact-tags";

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; tag?: string }> }) {
  const session = await requireAuth();
  const params = await searchParams;
  const q = (params.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(100000, Number.parseInt(params.page ?? "1") || 1));
  if (!isDbConfigured()) return <p role="alert">No se pudo cargar el directorio. Revisá la conexión a la base de datos.</p>;
  const viewer = await contactViewer(session);
  const catalog = await listTagCatalog(db, viewer.organizationId);
  const tag = catalog.some(g => g.tags.some(t => t.id === params.tag)) ? params.tag ?? "" : "";
  const { rows, total } = await listContacts(viewer, q, page, tag || null);
  const tagsByContact = await listTagsForContacts(db, viewer.organizationId, rows.map(r => r.id));
  const href = (p: number) => `/admin/contacts?${new URLSearchParams({ q, page: String(p), ...(tag ? { tag } : {}) })}`;
  return <div className="space-y-6">
    <PageHeader title="Contactos" description="Las personas primero. Toda la relación comercial en una misma ficha."
      actions={canAssignLead(viewer.role) ? <Link className="rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white" href="/admin/leads/new">+ Nueva oportunidad</Link> : undefined} />
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
      <form className="flex w-full max-w-3xl flex-wrap items-center gap-3"><Search aria-hidden="true" className="size-5 shrink-0 text-slate-400" />
        <input name="q" aria-label="Nombre, teléfono o email" placeholder="Buscar por nombre, teléfono o email" defaultValue={q} maxLength={100} className="min-w-0 flex-1 rounded-md border border-slate-200 px-3 py-2 text-sm" />
        {catalog.some(g => g.tags.length) && <select name="tag" aria-label="Etiqueta" defaultValue={tag} className="rounded-md border border-slate-200 bg-white px-2 py-2 text-sm"><option value="">Todas las etiquetas</option>{catalog.filter(g => g.tags.length).map(g => <optgroup key={g.id} label={g.name}>{g.tags.map(t => <option key={t.id} value={t.id}>{t.name}{t.isActive ? "" : " (inactiva)"}</option>)}</optgroup>)}</select>}
        <button className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium">Buscar</button>
      </form><span className="text-sm text-slate-500">{total} contactos</span>
    </div>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="hidden grid-cols-[2fr_1fr_1.5fr_1fr] gap-4 border-b bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:grid"><span>Contacto</span><span>Teléfono</span><span>Email</span><span>Registrado</span></div>
      {rows.map(c => <Link key={c.id} href={`/admin/contacts/${c.id}`} className="group grid items-center gap-2 border-b border-slate-100 px-5 py-4 transition hover:bg-sky-50/60 lg:grid-cols-[2fr_1fr_1.5fr_1fr] lg:gap-4">
        <div className="flex min-w-0 items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><ContactRound className="size-5" /></span><span className="min-w-0"><span className="block truncate font-semibold text-slate-800">{displayName(c.firstName, c.lastName)}</span>{(tagsByContact.get(c.id) ?? []).length > 0 && <span className="mt-1 flex flex-wrap gap-1">{(tagsByContact.get(c.id) ?? []).slice(0, 4).map(t => <TagChip key={t.id} name={t.name} color={t.color} title={t.groupName} />)}{(tagsByContact.get(c.id) ?? []).length > 4 && <span className="text-xs text-slate-500">+{(tagsByContact.get(c.id) ?? []).length - 4}</span>}</span>}</span><ArrowUpRight className="size-4 shrink-0 text-slate-400 group-hover:text-sky-700" /></div>
        <span className="text-sm text-slate-600">{displayPhone(c.phone)}</span><span className="truncate text-sm text-slate-500">{c.email || "Sin email"}</span><span className="text-sm text-slate-500">{formatDate(c.createdAt)}</span>
      </Link>)}
      {!rows.length && <div className="px-6 py-16 text-center"><ContactRound className="mx-auto mb-3 size-9 text-sky-600" /><h2 className="font-semibold">{q || tag ? "No encontramos contactos con esa búsqueda" : "Todavía no hay contactos para mostrar"}</h2><p className="mt-2 text-sm text-slate-500">Los contactos permanecen acá aunque sus oportunidades se cierren.</p>{(q || tag) && <Link href="/admin/contacts" className="mt-4 inline-block text-sm font-medium text-sky-700">Limpiar búsqueda</Link>}</div>}
    </div>
    <nav aria-label="Páginas de contactos" className="flex justify-between text-sm">{page > 1 ? <Link href={href(page - 1)}>← Anterior</Link> : <span />}<span>Página {page}</span>{page * 30 < total ? <Link href={href(page + 1)}>Siguiente →</Link> : <span />}</nav>
  </div>;
}
