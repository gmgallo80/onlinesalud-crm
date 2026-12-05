"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoneyArs, parseMoneyInput } from "@/lib/money";

import { updateSaleAction } from "./actions";
import { commissionAmount, discountedFee } from "./calc";
import { FIRST_INSTALLMENT_LABELS, FIRST_INSTALLMENT_OPTIONS, SALE_STATUSES, SALE_STATUS_LABELS } from "./constants";

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const label = "block text-xs font-medium text-muted-foreground";

export type SaleFormInitial = {
  status: string;
  closedAt: string;
  effectiveFrom: string | null;
  affiliateNumber: string | null;
  providerId: string | null;
  planId: string | null;
  capitas: number;
  baseFee: string | null;
  discountPct: string | null;
  finalFee: string | null;
  firstInstallmentPaid: string;
  comment: string | null;
  sellerId: string | null;
  commissionableAmount: string | null;
  commissionPct: string | null;
  commissionStatus: string;
  commissionPaidAt: string | null;
  commissionPeriod: string | null;
  liquidatedAt: string | null;
  liquidatedAmount: string | null;
};

function toInput(n: string | null): string {
  return n == null ? "" : String(Number(n));
}

export function SaleForm({
  saleId,
  initial,
  providers,
  sellers,
  canMoney,
}: {
  saleId: string;
  initial: SaleFormInitial;
  providers: { id: string; name: string; plans: { id: string; name: string }[] }[];
  sellers: { id: string; fullName: string }[];
  canMoney: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [providerId, setProviderId] = useState(initial.providerId ?? "");
  const [base, setBase] = useState(toInput(initial.baseFee));
  const [discount, setDiscount] = useState(toInput(initial.discountPct));
  const [commissionable, setCommissionable] = useState(toInput(initial.commissionableAmount));
  const [pct, setPct] = useState(toInput(initial.commissionPct));
  const plans = useMemo(() => providers.find((p) => p.id === providerId)?.plans ?? [], [providers, providerId]);
  const discounted = discountedFee(parseMoneyInput(base), discount ? discount.replace(",", ".") : null);
  const commission = commissionAmount(parseMoneyInput(commissionable), pct ? pct.replace(",", ".") : null);

  return (
    <form
      className="space-y-6"
      action={(fd) =>
        startTransition(async () => {
          const r = await updateSaleAction(saleId, fd);
          if (r.ok) {
            toast.success("Venta guardada");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">Contrato</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            Estado
            <select name="status" defaultValue={initial.status} className={field}>
              {SALE_STATUSES.map((s) => <option key={s} value={s}>{SALE_STATUS_LABELS[s]}</option>)}
            </select>
          </label>
          <label className={label}>
            Fecha de cierre
            <Input type="date" name="closedAt" required defaultValue={initial.closedAt} />
          </label>
          <label className={label}>
            Vigencia desde
            <Input type="date" name="effectiveFrom" defaultValue={initial.effectiveFrom ?? ""} />
          </label>
          <label className={label}>
            N° de afiliado
            <Input name="affiliateNumber" maxLength={40} defaultValue={initial.affiliateNumber ?? ""} />
          </label>
          <label className={label}>
            Prepaga
            <select name="providerId" value={providerId} onChange={(e) => setProviderId(e.target.value)} className={field}>
              <option value="">—</option>
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className={label}>
            Plan
            <select key={providerId} name="planId" defaultValue={providerId === initial.providerId ? initial.planId ?? "" : ""} disabled={!providerId} className={field}>
              <option value="">—</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className={label}>
            Cápitas
            <Input type="number" name="capitas" min={1} max={30} defaultValue={initial.capitas} />
          </label>
          <label className={label}>
            ¿1ra cuota paga?
            <select name="firstInstallmentPaid" defaultValue={initial.firstInstallmentPaid} className={field}>
              {FIRST_INSTALLMENT_OPTIONS.map((o) => <option key={o} value={o}>{FIRST_INSTALLMENT_LABELS[o]}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">Cuotas</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            Cuota base (ARS)
            <Input name="baseFee" inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} />
          </label>
          <label className={label}>
            Descuento (%)
            <Input name="discountPct" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </label>
          <div className={label}>
            Cuota con descuento
            <p className="flex h-10 items-center text-sm font-medium text-slate-900">{discounted ? formatMoneyArs(discounted) : "—"}</p>
          </div>
          <label className={label}>
            Cuota final (después de aportes)
            <Input name="finalFee" inputMode="decimal" defaultValue={toInput(initial.finalFee)} />
          </label>
        </div>
      </section>

      {canMoney ? (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Comisión y cobro</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className={label}>
              Vendedor
              <select name="sellerId" defaultValue={initial.sellerId ?? ""} className={field}>
                <option value="">Sin vendedor</option>
                {sellers.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
              </select>
            </label>
            <label className={label}>
              Facturación comisionable (ARS)
              <Input name="commissionableAmount" inputMode="decimal" value={commissionable} onChange={(e) => setCommissionable(e.target.value)} />
            </label>
            <label className={label}>
              % de comisión
              <Input name="commissionPct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
            </label>
            <div className={label}>
              Comisión del vendedor
              <p className="flex h-10 items-center text-sm font-semibold text-slate-900">{commission ? formatMoneyArs(commission) : "—"}</p>
            </div>
            <label className={label}>
              Cobro de la comisión
              <select name="commissionStatus" defaultValue={initial.commissionStatus} className={field}>
                <option value="PENDING">Pendiente</option>
                <option value="PAID">Cobrada</option>
              </select>
            </label>
            <label className={label}>
              Fecha de cobro
              <Input type="date" name="commissionPaidAt" defaultValue={initial.commissionPaidAt ?? ""} />
            </label>
            <label className={label}>
              Período de cobro
              <Input type="month" name="commissionPeriod" defaultValue={initial.commissionPeriod ?? ""} />
            </label>
          </div>
          <h3 className="pt-2 text-sm font-semibold text-slate-800">Liquidación de la prepaga</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className={label}>
              Fecha de liquidación
              <Input type="date" name="liquidatedAt" defaultValue={initial.liquidatedAt ?? ""} />
            </label>
            <label className={label}>
              Monto liquidado (ARS)
              <Input name="liquidatedAmount" inputMode="decimal" defaultValue={toInput(initial.liquidatedAmount)} />
            </label>
          </div>
        </section>
      ) : null}

      <label className={label}>
        Comentario
        <Textarea name="comment" rows={2} maxLength={2000} defaultValue={initial.comment ?? ""} />
      </label>

      <Button type="submit" disabled={pending}>{pending ? "Guardando…" : "Guardar venta"}</Button>
    </form>
  );
}
