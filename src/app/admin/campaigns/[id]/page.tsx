import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CampaignDailyChart } from "@/features/campaigns/campaign-daily-chart";
import { SpendForm } from "@/features/campaigns/spend-form";
import { canViewCampaigns } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { formatCurrency } from "@/lib/utils";
import {
  formatMetricOrDash,
  getCampaignPerformanceDetail,
  resolveDateRange,
} from "@/services/campaign-performance";

const PLATFORM_LABELS: Record<string, string> = {
  GOOGLE: "Google Ads",
  META: "Meta Ads",
  MANUAL: "Manual",
  ORGANIC: "Orgánico",
  DIRECT: "Directo",
  OTHER: "Otro",
};

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Borrador",
  ACTIVE: "Activa",
  PAUSED: "Pausada",
  ENDED: "Finalizada",
};

interface CampaignDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}

function FunnelStep({
  label,
  value,
  isLast,
}: {
  label: string;
  value: number;
  isLast?: boolean;
}) {
  return (
    <div className="flex w-full items-center gap-2 sm:w-auto">
      <div className="min-w-0 flex-1 rounded-md border border-border bg-zinc-50 px-3 py-2 text-center sm:min-w-[7rem] sm:flex-none">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-semibold text-zinc-900">{value}</p>
      </div>
      {!isLast ? (
        <span className="hidden text-muted-foreground sm:inline" aria-hidden>
          →
        </span>
      ) : null}
    </div>
  );
}

export default async function CampaignDetailPage({
  params,
  searchParams,
}: CampaignDetailPageProps) {
  await requireCapability(canViewCampaigns);

  const { id } = await params;
  const sp = await searchParams;
  const dateRange = resolveDateRange({
    preset: sp.range,
    from: sp.from,
    to: sp.to,
  });
  const orgId = await getDefaultOrganizationId();
  const detail = await getCampaignPerformanceDetail({
    orgId,
    campaignId: id,
    dateRange,
  });

  if (!detail) notFound();

  const backHref = `/admin/campaigns?range=${dateRange.preset}${
    dateRange.preset === "custom"
      ? `&from=${dateRange.startDate}&to=${dateRange.endDate}`
      : ""
  }`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.name}
        description={`${PLATFORM_LABELS[detail.platform] ?? detail.platform} · ${dateRange.startDate} → ${dateRange.endDate}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="secondary">
              {STATUS_LABELS[detail.status] ?? detail.status}
            </Badge>
            <Link
              href={backHref}
              className="text-sm text-muted-foreground underline-offset-2 hover:underline"
            >
              Volver
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Inversión
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Spend</span>
              <span className="shrink-0 font-medium">
                {formatCurrency(detail.spend, detail.currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Impresiones</span>
              <span className="shrink-0">{formatMetricOrDash(detail.impressions)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Clicks</span>
              <span className="shrink-0">{formatMetricOrDash(detail.clicks)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">CTR</span>
              <span className="shrink-0">{formatMetricOrDash(detail.ctr, { percent: true })}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">CPC</span>
              <span className="shrink-0">
                {formatMetricOrDash(detail.cpc, {
                  currency: detail.currency,
                  digits: 2,
                })}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Generación
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Visitantes</span>
              <span className="shrink-0">{detail.visitors}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Leads</span>
              <span className="shrink-0">{detail.leads}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Cotizados</span>
              <span className="shrink-0">{detail.quoted}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Conversión comercial
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Enviados a prepaga</span>
              <span className="shrink-0">{detail.submitted}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Altas</span>
              <span className="shrink-0">{detail.won}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Eficiencia
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="min-w-0">CPL</span>
              <span className="shrink-0">
                {formatMetricOrDash(detail.cpl, { currency: detail.currency })}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Costo / cotizado</span>
              <span className="shrink-0">
                {formatMetricOrDash(detail.costPerQuoted, {
                  currency: detail.currency,
                })}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Costo / enviado a la prepaga</span>
              <span className="shrink-0">
                {formatMetricOrDash(detail.costPerSubmitted, {
                  currency: detail.currency,
                })}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">Costo / alta</span>
              <span className="shrink-0">
                {formatMetricOrDash(detail.costPerWon, {
                  currency: detail.currency,
                })}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Embudo</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:overflow-x-auto">
            <FunnelStep label="Clicks" value={detail.funnel.clicks} />
            <FunnelStep label="Visitantes" value={detail.funnel.visitors} />
            <FunnelStep label="Leads" value={detail.funnel.leads} />
            <FunnelStep label="Cotizados" value={detail.funnel.quoted} />
            <FunnelStep label="Enviados a prepaga" value={detail.funnel.submitted} />
            <FunnelStep label="Altas" value={detail.funnel.won} isLast />
          </div>
        </CardContent>
      </Card>

      {detail.daily.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Métricas diarias</CardTitle>
          </CardHeader>
          <CardContent>
            <CampaignDailyChart data={detail.daily} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Agregar spend manual</CardTitle>
        </CardHeader>
        <CardContent>
          <SpendForm campaignId={detail.campaignId} />
        </CardContent>
      </Card>
    </div>
  );
}
