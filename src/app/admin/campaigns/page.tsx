import Link from "next/link";

import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isDbConfigured } from "@/db";
import { SpendForm } from "@/features/campaigns/spend-form";
import { SyncAdsButton } from "@/features/campaigns/sync-ads-button";
import { canViewCampaigns } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { formatCurrency } from "@/lib/utils";
import { getAdSyncStates } from "@/services/ads-sync";
import {
  formatMetricOrDash,
  getCampaignPerformanceList,
  resolveDateRange,
  type CampaignPlatformFilter,
} from "@/services/campaign-performance";
import { Megaphone } from "lucide-react";

const PLATFORM_TABS: Array<{ value: CampaignPlatformFilter; label: string }> = [
  { value: "TODAS", label: "Todas" },
  { value: "GOOGLE", label: "Google Ads" },
  { value: "META", label: "Meta Ads" },
  { value: "MANUAL", label: "Manual" },
];

const RANGE_OPTIONS = [
  { value: "today", label: "Hoy" },
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "this_month", label: "Este mes" },
  { value: "last_month", label: "Mes anterior" },
  { value: "custom", label: "Personalizado" },
] as const;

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

interface CampaignsPageProps {
  searchParams: Promise<{
    platform?: string;
    range?: string;
    from?: string;
    to?: string;
  }>;
}

export default async function CampaignsPage({ searchParams }: CampaignsPageProps) {
  await requireCapability(canViewCampaigns);

  const params = await searchParams;
  const platform = (params.platform ?? "TODAS").toUpperCase() as CampaignPlatformFilter;
  const safePlatform: CampaignPlatformFilter = PLATFORM_TABS.some(
    (t) => t.value === platform
  )
    ? platform
    : "TODAS";

  const dateRange = resolveDateRange({
    preset: params.range,
    from: params.from,
    to: params.to,
  });

  const orgId = await getDefaultOrganizationId();
  const [rows, syncStates] = await Promise.all([
    getCampaignPerformanceList({
      orgId,
      platform: safePlatform,
      dateRange,
    }),
    getAdSyncStates(orgId),
  ]);

  function hrefFor(next: {
    platform?: string;
    range?: string;
    from?: string;
    to?: string;
  }) {
    const sp = new URLSearchParams();
    sp.set("platform", next.platform ?? safePlatform);
    sp.set("range", next.range ?? dateRange.preset);
    const from = next.from ?? params.from;
    const to = next.to ?? params.to;
    if ((next.range ?? dateRange.preset) === "custom") {
      if (from) sp.set("from", from);
      if (to) sp.set("to", to);
    }
    return `/admin/campaigns?${sp.toString()}`;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campañas"
        description="Inversión publicitaria, generación y eficiencia comercial."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <SyncAdsButton
          provider="google"
          status={syncStates.GOOGLE_ADS?.status}
          lastSyncAt={syncStates.GOOGLE_ADS?.lastSyncAt}
          lastError={syncStates.GOOGLE_ADS?.lastError}
        />
        <SyncAdsButton
          provider="meta"
          status={syncStates.META_ADS?.status}
          lastSyncAt={syncStates.META_ADS?.lastSyncAt}
          lastError={syncStates.META_ADS?.lastError}
        />
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-border bg-white p-4">
        <div className="flex flex-wrap gap-2">
          {PLATFORM_TABS.map((tab) => {
            const active = safePlatform === tab.value;
            return (
              <Link
                key={tab.value}
                href={hrefFor({ platform: tab.value })}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-zinc-900 text-white"
                    : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <form method="get" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <input type="hidden" name="platform" value={safePlatform} />
          <div className="min-w-0 sm:min-w-[10rem]">
            <label
              htmlFor="range"
              className="text-xs font-medium text-muted-foreground"
            >
              Período
            </label>
            <select
              id="range"
              name="range"
              defaultValue={dateRange.preset}
              className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          {dateRange.preset === "custom" || params.range === "custom" ? (
            <>
              <div>
                <label
                  htmlFor="from"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Desde
                </label>
                <input
                  id="from"
                  name="from"
                  type="date"
                  defaultValue={params.from ?? dateRange.startDate}
                  className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="to"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Hasta
                </label>
                <input
                  id="to"
                  name="to"
                  type="date"
                  defaultValue={params.to ?? dateRange.endDate}
                  className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
                />
              </div>
            </>
          ) : null}
          <button
            type="submit"
            className="min-h-11 w-full rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-800 sm:w-auto sm:min-h-0 sm:py-1.5"
          >
            Aplicar
          </button>
          <p className="text-xs text-muted-foreground self-center">
            {dateRange.startDate} → {dateRange.endDate}
          </p>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="Sin campañas"
          description={
            isDbConfigured()
              ? "No hay campañas para este filtro. Creá campañas, sincronizá anuncios o ejecutá el seed."
              : "Configure DATABASE_URL para gestionar campañas."
          }
        />
      ) : (
        <>
          <ul className="space-y-3 lg:hidden">
            {rows.map((row) => {
              const detailHref = `/admin/campaigns/${row.campaignId}?range=${dateRange.preset}${
                dateRange.preset === "custom"
                  ? `&from=${dateRange.startDate}&to=${dateRange.endDate}`
                  : ""
              }`;
              return (
                <li
                  key={row.campaignId}
                  className="rounded-lg border border-border bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={detailHref}
                        className="font-medium text-zinc-900 underline-offset-2 hover:underline"
                      >
                        {row.name}
                      </Link>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {PLATFORM_LABELS[row.platform] ?? row.platform}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0">
                      {STATUS_LABELS[row.status] ?? row.status}
                    </Badge>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Spend</dt>
                      <dd>{formatCurrency(row.spend, row.currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Leads</dt>
                      <dd>{row.leads}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">CPL</dt>
                      <dd>
                        {formatMetricOrDash(row.cpl, { currency: row.currency })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Altas</dt>
                      <dd>{row.won}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="mb-2 text-xs text-muted-foreground">
                      Spend manual
                    </p>
                    <SpendForm campaignId={row.campaignId} />
                  </div>
                  <Link
                    href={detailHref}
                    className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input bg-background text-sm font-medium hover:bg-accent"
                  >
                    Ver campaña
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-x-auto rounded-lg border border-border bg-white lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaña</TableHead>
                  <TableHead>Plataforma</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Spend</TableHead>
                  <TableHead>Impresiones</TableHead>
                  <TableHead>Clicks</TableHead>
                  <TableHead>CTR</TableHead>
                  <TableHead>CPC</TableHead>
                  <TableHead>Leads</TableHead>
                  <TableHead>CPL</TableHead>
                  <TableHead>Cotizados</TableHead>
                  <TableHead>Enviados a prepaga</TableHead>
                  <TableHead>Altas</TableHead>
                  <TableHead>Costo/Alta</TableHead>
                  <TableHead>Spend manual</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.campaignId}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/admin/campaigns/${row.campaignId}?range=${dateRange.preset}${
                          dateRange.preset === "custom"
                            ? `&from=${dateRange.startDate}&to=${dateRange.endDate}`
                            : ""
                        }`}
                        className="text-zinc-900 underline-offset-2 hover:underline"
                      >
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {PLATFORM_LABELS[row.platform] ?? row.platform}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {STATUS_LABELS[row.status] ?? row.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {formatCurrency(row.spend, row.currency)}
                    </TableCell>
                    <TableCell>
                      {formatMetricOrDash(row.impressions)}
                    </TableCell>
                    <TableCell>{formatMetricOrDash(row.clicks)}</TableCell>
                    <TableCell>
                      {formatMetricOrDash(row.ctr, { percent: true })}
                    </TableCell>
                    <TableCell>
                      {formatMetricOrDash(row.cpc, {
                        currency: row.currency,
                        digits: 2,
                      })}
                    </TableCell>
                    <TableCell>{row.leads}</TableCell>
                    <TableCell>
                      {formatMetricOrDash(row.cpl, { currency: row.currency })}
                    </TableCell>
                    <TableCell>{row.quoted}</TableCell>
                    <TableCell>{row.submitted}</TableCell>
                    <TableCell>{row.won}</TableCell>
                    <TableCell>
                      {formatMetricOrDash(row.costPerWon, {
                        currency: row.currency,
                      })}
                    </TableCell>
                    <TableCell>
                      <SpendForm campaignId={row.campaignId} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
