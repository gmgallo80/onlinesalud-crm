import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { SaleForm } from "@/features/sales/sale-form";
import { canManageCatalog, canViewAllLeads } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { displayName, displayPhone } from "@/lib/utils";
import { listProvidersWithPlans } from "@/services/health-providers";
import { getSale, listSellers } from "@/services/sales";
import { INCOME_TYPE_LABELS } from "@/types";

function dmy(d: string | null): string {
  return d ? d.split("-").reverse().join("/") : "—";
}

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAuth();
  if (!isDbConfigured()) notFound();
  const { id } = await params;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const seeAll = canViewAllLeads(session.role);
  const canMoney = canManageCatalog(session.role);
  const found = await getSale(db, { orgId, dbUserId, seeAll }, id);
  if (!found) notFound();
  const { sale, lead, contact } = found;
  const [providers, sellers] = await Promise.all([listProvidersWithPlans(db, orgId), canMoney ? listSellers(db, orgId) : Promise.resolve([])]);
  const name = displayName(contact.firstName, contact.lastName);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Venta · ${name}`}
        description={`Cerrada el ${dmy(sale.closedAt)}`}
        actions={
          <div className="flex gap-2">
            <Link href={`/admin/leads/${lead.id}`} className="inline-flex min-h-10 items-center rounded-md border px-4 text-sm font-medium">Ver oportunidad</Link>
            <Link href="/admin/ventas" className="inline-flex min-h-10 items-center px-2 text-sm text-muted-foreground">← Ventas</Link>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <CardContent className="pt-6">
            <SaleForm
              saleId={sale.id}
              canMoney={canMoney}
              providers={providers.map((p) => ({ id: p.id, name: p.name, plans: p.plans.map((pl) => ({ id: pl.id, name: pl.name })) }))}
              sellers={sellers.filter((u) => u.isActive || u.id === sale.sellerId).map((u) => ({ id: u.id, fullName: u.fullName }))}
              initial={{
                status: sale.status,
                closedAt: sale.closedAt,
                effectiveFrom: sale.effectiveFrom,
                affiliateNumber: sale.affiliateNumber,
                providerId: sale.providerId,
                planId: sale.planId,
                capitas: sale.capitas,
                baseFee: sale.baseFee,
                discountPct: sale.discountPct,
                finalFee: sale.finalFee,
                firstInstallmentPaid: sale.firstInstallmentPaid,
                comment: sale.comment,
                sellerId: sale.sellerId,
                commissionableAmount: sale.commissionableAmount,
                commissionPct: sale.commissionPct,
                commissionStatus: sale.commissionStatus,
                commissionPaidAt: sale.commissionPaidAt,
                commissionPeriod: sale.commissionPeriod,
                liquidatedAt: sale.liquidatedAt,
                liquidatedAmount: sale.liquidatedAmount,
              }}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Titular</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p><span className="text-muted-foreground">Nombre:</span> {name}</p>
            <p><span className="text-muted-foreground">Teléfono:</span> {displayPhone(contact.phone)}</p>
            <p><span className="text-muted-foreground">DNI:</span> {lead.holderDni ?? "—"}</p>
            <p><span className="text-muted-foreground">CUIL:</span> {lead.holderCuil ?? "—"}</p>
            <p><span className="text-muted-foreground">Situación:</span> {lead.incomeType ? INCOME_TYPE_LABELS[lead.incomeType] : "—"}</p>
            <p><span className="text-muted-foreground">Grupo:</span> {summarizeFamilyGroup(lead.familyGroup ?? []) || "—"}</p>
            <p><span className="text-muted-foreground">Residencia:</span> {lead.zone ?? "—"}</p>
            <p><span className="text-muted-foreground">Pagador:</span> {lead.payerIsHolder ? "El titular" : lead.payerName ?? "Otro"}</p>
            {lead.adminComment ? <p className="rounded-md bg-amber-50 p-2 text-amber-900"><span className="font-medium">Para administración:</span> {lead.adminComment}</p> : null}
            <p className="pt-2 text-xs text-muted-foreground">Los datos del titular se editan en la oportunidad.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
