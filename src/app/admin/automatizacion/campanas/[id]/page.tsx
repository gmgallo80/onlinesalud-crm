import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { formatDateTime } from "@/lib/datetime";
import { getDefaultOrganizationId } from "@/lib/org";
import { CampaignResults } from "@/features/automation/campaign-results";
import { AUDIENCE_SEGMENT_LABELS, type AudienceSegment } from "@/features/automation/types";
import { getCampaign } from "@/services/outreach";
const CHANNEL: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", TASK: "Tareas" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) notFound();
  const found = await getCampaign(db, await getDefaultOrganizationId(), (await params).id);
  if (!found) notFound();
  const { campaign: c, recipients, results } = found;
  const segments = Array.isArray(c.audience.segments) ? (c.audience.segments as AudienceSegment[]).map((x) => AUDIENCE_SEGMENT_LABELS[x] ?? x) : [];
  const stat = (n: number, label: string, tone: string) => (
    <div className={`rounded-xl border bg-white px-4 py-3 ${tone}`}>
      <p className="text-2xl font-semibold">{n}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title={c.name}
        description={`${CHANNEL[c.channel] ?? c.channel} · ${formatDateTime(c.createdAt)} · ${c.recipients} contactos: ${c.sent} enviados, ${c.skipped} omitidos, ${c.failed} con error${segments.length ? ` · Recontacto: ${segments.join(", ")}` : ""}`}
        actions={<Link href="/admin/automatizacion?tab=campanas" className="text-sm text-muted-foreground">← Campañas</Link>}
      />
      <div className="grid gap-3 sm:grid-cols-4">
        {stat(c.sent, "Enviados", "border-slate-200")}
        {stat(results.replied, "Respondieron por WhatsApp", "border-sky-200")}
        {stat(results.accepted, "Aceptaron → Recontactados", "border-teal-200")}
        {stat(results.declined, "No les interesa", "border-slate-200")}
      </div>
      <p className="text-sm text-slate-500">
        Marcá el resultado de cada persona. Los que aceptan vuelven al embudo en la columna <strong>Recontactados</strong> (etapa Nuevo, fuera de Archivados) y siguen el flujo normal: Contactado, Cotizado, Documentación…
      </p>
      <CampaignResults campaignId={c.id} rows={recipients} />
    </div>
  );
}
