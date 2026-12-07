import { withBase } from "@/lib/base-path";
import Link from "next/link";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { sum } from "@/features/sales/calc";
import { COMMISSION_STATUS_LABELS, SALE_STATUSES, SALE_STATUS_LABELS } from "@/features/sales/constants";
import { parseSalesFilters, SALE_DATE_PRESETS } from "@/features/sales/filters";
import { SalesTable } from "@/features/sales/sales-table";
import { canManageCatalog, canViewAllLeads } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { formatMoneyArs } from "@/lib/money";
import { getDefaultOrganizationId } from "@/lib/org";
import { listProvidersWithPlans } from "@/services/health-providers";
import { listCommissionPeriods, listSales, listSellers } from "@/services/sales";
import { INCOME_TYPE_LABELS, INCOME_TYPES_LIST } from "@/types";

const select = "h-9 rounded-md border border-slate-200 bg-white px-2 text-sm";

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAuth();
  if (!isDbConfigured()) return <PageHeader title="Ventas" description="Base de datos no configurada." />;
  const params = await searchParams;
  const f = parseSalesFilters(params);
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const seeAll = canViewAllLeads(session.role);
  const canMoney = canManageCatalog(session.role);
  const viewer = { orgId, dbUserId, seeAll };

  const [rows, providers, sellers, periods] = await Promise.all([
    listSales(db, viewer, f),
    listProvidersWithPlans(db, orgId),
    seeAll ? listSellers(db, orgId) : Promise.resolve([]),
    listCommissionPeriods(db, orgId),
  ]);

  const totalFees = sum(rows.map((r) => r.finalFee));
  const withFee = rows.filter((r) => r.finalFee != null).length;
  const pending = rows.filter((r) => r.commissionStatus === "PENDING").length;
  const qs = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));

  return (
    <div className="space-y-6">
      <PageHeader
        title={seeAll ? "Ventas" : "Mis ventas"}
        description="Cada oportunidad que pasa a Alta aprobada genera su venta. Acá se completan cuotas, vigencia, comisión y cobro."
        actions={<a href={withBase(`/admin/ventas/export?${qs}`)} className="inline-flex min-h-10 items-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium">Exportar Excel (CSV)</a>}
      />

      <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <input name="q" defaultValue={f.q ?? ""} placeholder="Nombre, DNI o teléfono" className={`${select} w-48`} aria-label="Buscar" />
        {seeAll ? (
          <select name="vendedor" defaultValue={f.sellerId ?? ""} className={select} aria-label="Vendedor">
            <option value="">Todos los vendedores</option>
            {sellers.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </select>
        ) : null}
        <select name="estado" defaultValue={f.status ?? ""} className={select} aria-label="Estado">
          <option value="">Todas (sin anuladas)</option>
          <option value="ALL">Todas (con anuladas)</option>
          {SALE_STATUSES.map((s) => <option key={s} value={s}>{SALE_STATUS_LABELS[s]}</option>)}
        </select>
        <select name="prepaga" defaultValue={f.providerId ?? ""} className={select} aria-label="Prepaga">
          <option value="">Todas las prepagas</option>
          {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select name="situacion" defaultValue={f.incomeType ?? ""} className={select} aria-label="Situación">
          <option value="">Todas las situaciones</option>
          {INCOME_TYPES_LIST.map((t) => <option key={t} value={t}>{INCOME_TYPE_LABELS[t]}</option>)}
        </select>
        <select name="cobro" defaultValue={f.commissionStatus ?? ""} className={select} aria-label="Cobro">
          <option value="">Cobro: todos</option>
          <option value="PENDING">{COMMISSION_STATUS_LABELS.PENDING}</option>
          <option value="PAID">{COMMISSION_STATUS_LABELS.PAID}</option>
        </select>
        <select name="periodo" defaultValue={f.period ?? ""} className={select} aria-label="Período de cobro">
          <option value="">Todos los períodos</option>
          <option value="_none">Sin período asignado</option>
          {periods.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select name="por" defaultValue={f.dateField === "created" ? "creada" : "cierre"} className={select} aria-label="Fecha de">
          <option value="cierre">Fecha de cierre</option>
          <option value="creada">Fecha de creación del prospecto</option>
        </select>
        <select name="fecha" defaultValue={f.preset} className={select} aria-label="Rango">
          {Object.entries(SALE_DATE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          <option value="custom">Personalizado</option>
        </select>
        <input type="date" name="desde" defaultValue={f.preset === "custom" ? f.from ?? "" : ""} className={select} aria-label="Desde" />
        <input type="date" name="hasta" defaultValue={f.preset === "custom" ? f.to ?? "" : ""} className={select} aria-label="Hasta" />
        <button className="h-9 rounded-md bg-teal-700 px-4 font-semibold text-white">Filtrar</button>
        <Link href="/admin/ventas" className="h-9 px-2 leading-9 text-slate-500">Limpiar</Link>
      </form>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Ventas", String(rows.length)],
          ["Cápitas", String(sum(rows.map((r) => r.capitas)))],
          ["Fact. comisionable", formatMoneyArs(sum(rows.map((r) => r.commissionableAmount))) || "$ 0"],
          ["Cuota promedio", withFee ? formatMoneyArs(totalFees / withFee) : "—"],
          ["Comisión vendedores", formatMoneyArs(sum(rows.map((r) => r.commissionAmount))) || "$ 0"],
          ["Comisiones pendientes", `${pending} de ${rows.length}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <SalesTable
        canMoney={canMoney}
        showSeller={seeAll}
        rows={rows.map((r) => ({
          id: r.id,
          leadId: r.leadId,
          titular: [r.firstName, r.lastName].filter(Boolean).join(" ") || "Sin nombre",
          seller: r.sellerName,
          status: r.status,
          incomeType: r.incomeType ? INCOME_TYPE_LABELS[r.incomeType] : null,
          closedAt: r.closedAt,
          effectiveFrom: r.effectiveFrom,
          capitas: r.capitas,
          providerPlan: [r.provider, r.plan].filter(Boolean).join(" · ") || null,
          firstInstallmentPaid: r.firstInstallmentPaid,
          finalFee: r.finalFee,
          commissionable: r.commissionableAmount,
          commissionPct: r.commissionPct,
          commission: r.commissionAmount,
          commissionStatus: r.commissionStatus,
          period: r.commissionPeriod,
          zone: r.zone,
          comment: r.comment,
        }))}
      />
    </div>
  );
}
