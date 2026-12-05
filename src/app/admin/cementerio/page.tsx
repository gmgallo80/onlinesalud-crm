import Link from "next/link";
import { and, desc, eq, ilike, isNotNull, or, sql, type SQL } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { contacts, healthProviders, leads, users } from "@/db/schema";
import { ReactivateButton } from "@/features/cementerio/lead-archive-buttons";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { canViewAllLeads } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { formatDate } from "@/lib/datetime";
import { getDefaultOrganizationId } from "@/lib/org";
import { displayName } from "@/lib/utils";
import { leadOwnershipCondition } from "@/services/ownership";
import { listSellers } from "@/services/sales";
import { INCOME_TYPE_LABELS, INCOME_TYPES_LIST, LOST_REASON_LABELS } from "@/types";

const LIMIT = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const select = "h-9 rounded-md border border-slate-200 bg-white px-2 text-sm";
const BUCKETS = [
  { key: "recent", label: "Recientes · menos de 30 días", max: 30 },
  { key: "mid", label: "30 a 90 días", max: 90 },
  { key: "old", label: "Más de 90 días", max: Infinity },
] as const;

export default async function CementerioPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireAuth();
  if (!isDbConfigured()) return <PageHeader title="Cementerio" description="Base de datos no configurada." />;
  const p = await searchParams;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const seeAll = canViewAllLeads(session.role);

  const conds: (SQL | undefined)[] = [eq(leads.organizationId, orgId), isNotNull(leads.archivedAt), leadOwnershipCondition(session.role, dbUserId)];
  if (seeAll && p.vendedor && UUID.test(p.vendedor)) conds.push(eq(leads.assignedToId, p.vendedor));
  if (p.fuente) conds.push(ilike(leads.source, `%${p.fuente.slice(0, 60).replace(/[\\%_]/g, "\\$&")}%`));
  if (p.situacion && (INCOME_TYPES_LIST as string[]).includes(p.situacion)) conds.push(sql`${leads.incomeType}::text = ${p.situacion}`);
  if (p.motivo === "NO_RESPONSE") conds.push(eq(leads.archivedReason, "NO_RESPONSE"));
  else if (p.motivo === "LOST") conds.push(eq(leads.archivedReason, "LOST"));
  else if (p.motivo === "MANUAL") conds.push(eq(leads.archivedReason, "MANUAL"));
  if (p.q) {
    const q = `%${p.q.slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(or(ilike(sql`concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})`, q), ilike(contacts.phone, q)));
  }
  const where = and(...conds);

  const [rows, [{ total }], sellers, sources] = await Promise.all([
    db.select({
      id: leads.id, firstName: contacts.firstName, lastName: contacts.lastName, zone: leads.zone, familyGroup: leads.familyGroup,
      archivedAt: leads.archivedAt, archivedReason: leads.archivedReason, lostReason: leads.lostReason, seller: users.fullName,
      provider: healthProviders.name, source: leads.source,
    })
      .from(leads).innerJoin(contacts, eq(contacts.id, leads.contactId))
      .leftJoin(users, eq(users.id, leads.assignedToId))
      .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId))
      .where(where).orderBy(desc(leads.archivedAt)).limit(LIMIT),
    db.select({ total: sql<number>`count(*)::int` }).from(leads).innerJoin(contacts, eq(contacts.id, leads.contactId)).where(where),
    seeAll ? listSellers(db, orgId) : Promise.resolve([]),
    db.selectDistinct({ s: leads.source }).from(leads).where(and(eq(leads.organizationId, orgId), isNotNull(leads.source))),
  ]);

  const now = Date.now();
  const ageDays = (d: Date | null) => (d ? Math.floor((now - d.getTime()) / 86_400_000) : 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Cementerio" description="Oportunidades archivadas por inactividad o a mano. Reactivá las que valga la pena retomar: vuelven a 1ª gestión." />
      <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <input name="q" defaultValue={p.q ?? ""} placeholder="Nombre o teléfono" className={`${select} w-48`} aria-label="Buscar" />
        {seeAll ? (
          <select name="vendedor" defaultValue={p.vendedor ?? ""} className={select} aria-label="Vendedor">
            <option value="">Todos los vendedores</option>
            {sellers.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </select>
        ) : null}
        <select name="fuente" defaultValue={p.fuente ?? ""} className={select} aria-label="Fuente">
          <option value="">Todas las fuentes</option>
          {sources.map((s) => s.s).filter(Boolean).map((s) => <option key={s!} value={s!}>{s}</option>)}
        </select>
        <select name="situacion" defaultValue={p.situacion ?? ""} className={select} aria-label="Situación">
          <option value="">Todas las situaciones</option>
          {INCOME_TYPES_LIST.map((t) => <option key={t} value={t}>{INCOME_TYPE_LABELS[t]}</option>)}
        </select>
        <select name="motivo" defaultValue={p.motivo ?? ""} className={select} aria-label="Motivo">
          <option value="">Todos los motivos</option>
          <option value="NO_RESPONSE">Nunca respondieron</option>
          <option value="LOST">Descartados</option>
          <option value="MANUAL">Archivados a mano</option>
        </select>
        <button className="h-9 rounded-md bg-teal-700 px-4 font-semibold text-white">Filtrar</button>
        <Link href="/admin/cementerio" className="h-9 px-2 leading-9 text-slate-500">Limpiar</Link>
        <span className="ml-auto text-slate-500">{rows.length} / {total} fichas archivadas</span>
      </form>

      <div className="grid gap-4 lg:grid-cols-3">
        {BUCKETS.map((b, i) => {
          const min = i === 0 ? 0 : BUCKETS[i - 1]!.max;
          const items = rows.filter((r) => ageDays(r.archivedAt) >= min && ageDays(r.archivedAt) < b.max);
          return (
            <section key={b.key} className="rounded-xl border border-slate-200 bg-slate-50">
              <h2 className="flex items-center justify-between border-b px-4 py-3 text-sm font-semibold">{b.label}<span className="rounded-full bg-white px-2 text-xs">{items.length}</span></h2>
              <div className="max-h-[70vh] space-y-2 overflow-y-auto p-3">
                {items.map((r) => (
                  <article key={r.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
                    <Link href={`/admin/leads/${r.id}`} className="font-medium text-slate-900 hover:underline">{displayName(r.firstName, r.lastName)}</Link>
                    <p className="mt-0.5 text-xs text-slate-500">{[summarizeFamilyGroup(r.familyGroup ?? []) || null, r.zone, r.provider].filter(Boolean).join(" · ")}</p>
                    <p className="text-xs text-slate-500">{[r.seller ?? "Sin vendedor", r.lostReason ? LOST_REASON_LABELS[r.lostReason] : r.archivedReason === "MANUAL" ? "A mano" : null].filter(Boolean).join(" · ")}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-400">Archivada {formatDate(r.archivedAt)}</span>
                      <ReactivateButton leadId={r.id} />
                    </div>
                  </article>
                ))}
                {!items.length ? <p className="py-6 text-center text-xs text-slate-400">Vacío</p> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
