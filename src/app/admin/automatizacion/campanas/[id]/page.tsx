import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { formatDateTime } from "@/lib/datetime";
import { getDefaultOrganizationId } from "@/lib/org";
import { cn, displayName, displayPhone } from "@/lib/utils";
import { getCampaign } from "@/services/outreach";

const STATUS: Record<string, string> = { SENT: "Enviado", MOCK: "Modo prueba", FAILED: "Error", SKIPPED: "Omitido" };
const CHANNEL: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", TASK: "Tareas" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) notFound();
  const found = await getCampaign(db, await getDefaultOrganizationId(), (await params).id);
  if (!found) notFound();
  const { campaign: c, recipients } = found;
  return (
    <div className="space-y-6">
      <PageHeader
        title={c.name}
        description={`${CHANNEL[c.channel] ?? c.channel} · ${formatDateTime(c.createdAt)} · ${c.recipients} contactos: ${c.sent} enviados, ${c.skipped} omitidos, ${c.failed} con error`}
        actions={<Link href="/admin/automatizacion?tab=campanas" className="text-sm text-muted-foreground">← Campañas</Link>}
      />
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-3 py-2">Contacto</th><th className="px-3 py-2">Teléfono</th><th className="px-3 py-2">Resultado</th><th className="px-3 py-2">Detalle</th></tr>
          </thead>
          <tbody>
            {recipients.map((r) => (
              <tr key={r.contactId} className="border-t border-slate-100">
                <td className="px-3 py-2">{r.leadId ? <Link href={`/admin/leads/${r.leadId}`} className="text-teal-800 hover:underline">{displayName(r.firstName, r.lastName)}</Link> : <Link href={`/admin/contacts/${r.contactId}`} className="text-teal-800 hover:underline">{displayName(r.firstName, r.lastName)}</Link>}</td>
                <td className="px-3 py-2">{displayPhone(r.phone)}</td>
                <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.status === "SENT" || r.status === "MOCK" ? "bg-emerald-50 text-emerald-800" : r.status === "FAILED" ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600")}>{STATUS[r.status] ?? r.status}</span></td>
                <td className="px-3 py-2 text-slate-500">{r.detail ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
