"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn, displayName, displayPhone } from "@/lib/utils";

import { respondRecipientAction } from "./actions";

export type CampaignRecipientRow = {
  contactId: string;
  leadId: string | null;
  status: string;
  detail: string | null;
  response: string | null;
  replied: boolean;
  firstName: string | null;
  lastName: string | null;
  phone: string;
};

const STATUS: Record<string, string> = { SENT: "Enviado", MOCK: "Modo prueba", FAILED: "Error", SKIPPED: "Omitido" };

export function CampaignResults({ campaignId, rows }: { campaignId: string; rows: CampaignRecipientRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function respond(contactId: string, response: "ACCEPTED" | "DECLINED" | null, ok: string) {
    startTransition(async () => {
      const r = await respondRecipientAction(campaignId, contactId, response);
      if (r.ok) {
        toast.success(ok);
        router.refresh();
      } else toast.error(r.error);
    });
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2">Contacto</th>
            <th className="px-3 py-2">Teléfono</th>
            <th className="px-3 py-2">Envío</th>
            <th className="px-3 py-2">Resultado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.contactId} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2">
                <Link href={r.leadId ? `/admin/leads/${r.leadId}` : `/admin/contacts/${r.contactId}`} className="text-teal-800 hover:underline">
                  {displayName(r.firstName, r.lastName)}
                </Link>
                {r.replied ? <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">Respondió</span> : null}
              </td>
              <td className="px-3 py-2">{displayPhone(r.phone)}</td>
              <td className="px-3 py-2">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.status === "SENT" || r.status === "MOCK" ? "bg-emerald-50 text-emerald-800" : r.status === "FAILED" ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600")}>
                  {STATUS[r.status] ?? r.status}
                </span>
                {r.detail ? <span className="mt-1 block text-xs text-slate-500">{r.detail}</span> : null}
              </td>
              <td className="px-3 py-2">
                {r.response === "ACCEPTED" ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">Aceptó · en Recontactados</span>
                  </span>
                ) : r.response === "DECLINED" ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">No le interesa</span>
                    <button type="button" disabled={pending} className="text-xs text-slate-500 underline" onClick={() => respond(r.contactId, null, "Marca quitada")}>Deshacer</button>
                  </span>
                ) : (
                  <span className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={pending || !r.leadId}
                      onClick={() => respond(r.contactId, "ACCEPTED", "Vuelve al embudo como Recontactado")}
                      className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Acepta → Recontactar
                    </button>
                    <button type="button" disabled={pending} onClick={() => respond(r.contactId, "DECLINED", "Marcado: no le interesa")} className="rounded-md border px-3 py-1.5 text-xs">
                      No le interesa
                    </button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
