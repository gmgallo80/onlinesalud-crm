"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { formatMoneyArs } from "@/lib/money";
import { cn } from "@/lib/utils";

import { markCommissionsAction } from "./actions";
import { COMMISSION_STATUS_LABELS, FIRST_INSTALLMENT_LABELS, SALE_STATUS_LABELS, isCommissionStatus, isFirstInstallment, isSaleStatus } from "./constants";

export type SaleRow = {
  id: string;
  leadId: string;
  titular: string;
  seller: string | null;
  status: string;
  incomeType: string | null;
  closedAt: string;
  effectiveFrom: string | null;
  capitas: number;
  providerPlan: string | null;
  firstInstallmentPaid: string;
  finalFee: string | null;
  commissionable: string | null;
  commissionPct: string | null;
  commission: string | null;
  commissionStatus: string;
  period: string | null;
  zone: string | null;
  comment: string | null;
};

export function dmy(d: string | null): string {
  return d ? d.split("-").reverse().join("/") : "—";
}

function monthLabel(d: string | null): string {
  if (!d) return "—";
  const [y, m] = d.split("-");
  return `${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][Number(m) - 1]}-${y!.slice(2)}`;
}

export function SalesTable({ rows, canMoney, showSeller }: { rows: SaleRow[]; canMoney: boolean; showSeller: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [period, setPeriod] = useState("");
  const [pending, startTransition] = useTransition();
  const all = rows.length > 0 && selected.length === rows.length;

  function bulk(input: { status?: "PENDING" | "PAID"; period?: string | null }, label: string) {
    startTransition(async () => {
      const r = await markCommissionsAction({ ids: selected, ...input });
      if (r.ok) {
        toast.success(`${label}: ${r.count ?? selected.length} ventas`);
        setSelected([]);
        router.refresh();
      } else toast.error(r.error);
    });
  }

  if (!rows.length) {
    return <p className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">No hay ventas con estos filtros. Las ventas se crean al pasar una oportunidad a Alta aprobada.</p>;
  }

  return (
    <div className="space-y-3">
      {canMoney && selected.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm">
          <span className="font-medium text-teal-900">{selected.length} seleccionadas</span>
          <button disabled={pending} onClick={() => bulk({ status: "PAID" }, "Marcadas como cobradas")} className="rounded-md bg-teal-700 px-3 py-1.5 font-semibold text-white">Marcar cobradas</button>
          <button disabled={pending} onClick={() => bulk({ status: "PENDING" }, "Marcadas como pendientes")} className="rounded-md border bg-white px-3 py-1.5">Marcar pendientes</button>
          <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 rounded-md border px-2" aria-label="Período de cobro" />
          <button disabled={pending || !period} onClick={() => bulk({ period }, `Período ${period}`)} className="rounded-md border bg-white px-3 py-1.5">Asignar período</button>
          <button disabled={pending} onClick={() => bulk({ period: null }, "Período quitado")} className="rounded-md px-3 py-1.5 text-slate-600">Quitar período</button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {canMoney ? (
                <th className="px-3 py-2">
                  <input type="checkbox" checked={all} onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])} aria-label="Seleccionar todas" />
                </th>
              ) : null}
              <th className="px-3 py-2">Cobro</th>
              {showSeller ? <th className="px-3 py-2">Vendedor</th> : null}
              <th className="px-3 py-2">Titular</th>
              <th className="px-3 py-2">Estado</th>
              <th className="px-3 py-2">Situación</th>
              <th className="px-3 py-2">Cierre</th>
              <th className="px-3 py-2">Vigencia</th>
              <th className="px-3 py-2">Cáp.</th>
              <th className="px-3 py-2">Prepaga · Plan</th>
              <th className="px-3 py-2">1ra cuota</th>
              <th className="px-3 py-2 text-right">Cuota final</th>
              <th className="px-3 py-2 text-right">Fact. comisionable</th>
              <th className="px-3 py-2 text-right">% com</th>
              <th className="px-3 py-2 text-right">Com. vendedor</th>
              <th className="px-3 py-2">Período</th>
              <th className="px-3 py-2">Residencia</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const on = selected.includes(r.id);
              return (
                <tr key={r.id} className={cn("border-t border-slate-100 hover:bg-slate-50", r.status === "CANCELLED" && "opacity-60")}>
                  {canMoney ? (
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={on} onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, r.id] : cur.filter((x) => x !== r.id)))} aria-label={`Seleccionar ${r.titular}`} />
                    </td>
                  ) : null}
                  <td className="px-3 py-2">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.commissionStatus === "PAID" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>
                      {isCommissionStatus(r.commissionStatus) ? COMMISSION_STATUS_LABELS[r.commissionStatus] : r.commissionStatus}
                    </span>
                  </td>
                  {showSeller ? <td className="px-3 py-2">{r.seller ?? "—"}</td> : null}
                  <td className="px-3 py-2">
                    <Link href={`/admin/ventas/${r.id}`} className="font-medium text-teal-800 hover:underline">{r.titular}</Link>
                    {r.comment ? <p className="max-w-[16rem] truncate text-xs text-slate-500" title={r.comment}>{r.comment}</p> : null}
                  </td>
                  <td className="px-3 py-2">{isSaleStatus(r.status) ? SALE_STATUS_LABELS[r.status] : r.status}</td>
                  <td className="px-3 py-2">{r.incomeType ?? "—"}</td>
                  <td className="px-3 py-2">{dmy(r.closedAt)}</td>
                  <td className="px-3 py-2">{monthLabel(r.effectiveFrom)}</td>
                  <td className="px-3 py-2">{r.capitas}</td>
                  <td className="px-3 py-2">{r.providerPlan ?? "—"}</td>
                  <td className="px-3 py-2">{isFirstInstallment(r.firstInstallmentPaid) ? FIRST_INSTALLMENT_LABELS[r.firstInstallmentPaid] : "—"}</td>
                  <td className="px-3 py-2 text-right">{formatMoneyArs(r.finalFee) || "—"}</td>
                  <td className="px-3 py-2 text-right">{formatMoneyArs(r.commissionable) || "—"}</td>
                  <td className="px-3 py-2 text-right">{r.commissionPct != null ? `${Number(r.commissionPct)}%` : "—"}</td>
                  <td className="px-3 py-2 text-right">{formatMoneyArs(r.commission) || "—"}</td>
                  <td className="px-3 py-2">{r.period ?? "—"}</td>
                  <td className="px-3 py-2">{r.zone ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
