import { and, eq, gte, lte, sql, inArray } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import {
  campaignDailyMetrics,
  campaigns,
  leads,
  trackingSessions,
} from "@/db/schema";
import type { Currency, LeadStage } from "@/types";

export type CampaignPlatformFilter =
  | "TODAS"
  | "GOOGLE"
  | "META"
  | "MANUAL";

export type DateRangePreset =
  | "today"
  | "7d"
  | "30d"
  | "this_month"
  | "last_month"
  | "custom";

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;
  preset: DateRangePreset;
}

export interface CampaignPerformanceRow {
  campaignId: string;
  name: string;
  platform: string;
  status: string;
  currency: Currency;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  cpc: number | null;
  visitors: number;
  leads: number;
  quoted: number;
  submitted: number;
  won: number;
  cpl: number | null;
  costPerQuoted: number | null;
  costPerSubmitted: number | null;
  costPerWon: number | null;
}

export interface CampaignDetailPerformance extends CampaignPerformanceRow {
  daily: Array<{
    date: string;
    spend: number;
    impressions: number;
    clicks: number;
  }>;
  funnel: {
    clicks: number;
    visitors: number;
    leads: number;
    quoted: number;
    submitted: number;
    won: number;
  };
}

const QUOTED_STAGES: LeadStage[] = ["QUOTED", "DOCUMENTATION", "SUBMITTED", "WON"];

const SUBMITTED_STAGES: LeadStage[] = ["SUBMITTED", "WON"];

function toNumber(value: string | number | null | undefined): number {
  if (value == null || value === "") return 0;
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isNaN(n) ? 0 : n;
}

function safeRatio(numerator: number, denominator: number): number | null {
  if (!denominator || denominator <= 0) return null;
  return numerator / denominator;
}

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Resolve date range from preset / custom bounds (America/Argentina style calendar days via UTC date slice). */
export function resolveDateRange(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
}): DateRange {
  const preset = (input.preset as DateRangePreset) || "30d";
  const today = new Date();
  today.setUTCHours(12, 0, 0, 0);

  if (preset === "custom" && input.from && input.to) {
    return { startDate: input.from, endDate: input.to, preset: "custom" };
  }

  if (preset === "today") {
    const d = formatYmd(today);
    return { startDate: d, endDate: d, preset: "today" };
  }

  if (preset === "7d") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 6);
    return {
      startDate: formatYmd(start),
      endDate: formatYmd(today),
      preset: "7d",
    };
  }

  if (preset === "this_month") {
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
    );
    return {
      startDate: formatYmd(start),
      endDate: formatYmd(today),
      preset: "this_month",
    };
  }

  if (preset === "last_month") {
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
    );
    const end = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
    );
    return {
      startDate: formatYmd(start),
      endDate: formatYmd(end),
      preset: "last_month",
    };
  }

  // default 30d
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 29);
  return {
    startDate: formatYmd(start),
    endDate: formatYmd(today),
    preset: preset === "30d" ? "30d" : "30d",
  };
}

function isQuoted(stage: LeadStage): boolean {
  return QUOTED_STAGES.includes(stage);
}

function isSubmitted(stage: LeadStage): boolean {
  return SUBMITTED_STAGES.includes(stage);
}

function platformMatches(
  platform: string,
  filter: CampaignPlatformFilter
): boolean {
  if (filter === "TODAS") return true;
  if (filter === "GOOGLE") return platform === "GOOGLE";
  if (filter === "META") return platform === "META";
  if (filter === "MANUAL") {
    return (
      platform === "MANUAL" ||
      platform === "ORGANIC" ||
      platform === "DIRECT" ||
      platform === "OTHER"
    );
  }
  return true;
}

export async function getCampaignPerformanceList(input: {
  orgId: string;
  platform?: CampaignPlatformFilter;
  dateRange: DateRange;
}): Promise<CampaignPerformanceRow[]> {
  if (!isDbConfigured()) return [];

  const filter = input.platform ?? "TODAS";
  const { startDate, endDate } = input.dateRange;

  try {
    const campaignRows = await db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        platform: campaigns.platform,
        status: campaigns.status,
        currency: campaigns.currency,
        spend: campaigns.spend,
        utmCampaign: campaigns.utmCampaign,
      })
      .from(campaigns)
      .where(eq(campaigns.organizationId, input.orgId));

    const filtered = campaignRows.filter((c) =>
      platformMatches(c.platform, filter)
    );
    if (filtered.length === 0) return [];

    const ids = filtered.map((c) => c.id);

    const dailyRows = await db
      .select({
        campaignId: campaignDailyMetrics.campaignId,
        spend: sql<string>`coalesce(sum(${campaignDailyMetrics.spend}), 0)`,
        impressions: sql<number>`coalesce(sum(${campaignDailyMetrics.impressions}), 0)`,
        clicks: sql<number>`coalesce(sum(${campaignDailyMetrics.clicks}), 0)`,
      })
      .from(campaignDailyMetrics)
      .where(
        and(
          eq(campaignDailyMetrics.organizationId, input.orgId),
          inArray(campaignDailyMetrics.campaignId, ids),
          gte(campaignDailyMetrics.date, startDate),
          lte(campaignDailyMetrics.date, endDate)
        )
      )
      .groupBy(campaignDailyMetrics.campaignId);

    const dailyByCampaign = new Map(
      dailyRows.map((r) => [
        r.campaignId,
        {
          spend: toNumber(r.spend),
          impressions: Number(r.impressions) || 0,
          clicks: Number(r.clicks) || 0,
        },
      ])
    );

    const leadRows = await db
      .select({
        campaignId: leads.campaignId,
        stage: leads.stage,
      })
      .from(leads)
      .where(
        and(
          eq(leads.organizationId, input.orgId),
          eq(leads.commercialClassification, "LEAD"),
          inArray(leads.campaignId, ids),
          gte(leads.createdAt, new Date(`${startDate}T00:00:00.000Z`)),
          lte(leads.createdAt, new Date(`${endDate}T23:59:59.999Z`))
        )
      );

    const leadsByCampaign = new Map<
      string,
      { leads: number; quoted: number; submitted: number; won: number }
    >();

    for (const row of leadRows) {
      if (!row.campaignId) continue;
      const bucket = leadsByCampaign.get(row.campaignId) ?? {
        leads: 0,
        quoted: 0,
        submitted: 0,
        won: 0,
      };
      bucket.leads += 1;
      if (isQuoted(row.stage)) bucket.quoted += 1;
      if (isSubmitted(row.stage)) bucket.submitted += 1;
      if (row.stage === "WON") bucket.won += 1;
      leadsByCampaign.set(row.campaignId, bucket);
    }

    // Visitors via tracking sessions matched to campaign utm_campaign when available
    const utmValues = filtered
      .map((c) => c.utmCampaign)
      .filter((v): v is string => Boolean(v));

    const visitorsByUtm = new Map<string, number>();
    if (utmValues.length > 0) {
      const sessionRows = await db
        .select({
          utmCampaign: trackingSessions.utmCampaign,
          visitors: sql<number>`count(distinct ${trackingSessions.visitorId})`,
        })
        .from(trackingSessions)
        .where(
          and(
            eq(trackingSessions.organizationId, input.orgId),
            inArray(trackingSessions.utmCampaign, utmValues),
            gte(trackingSessions.startedAt, new Date(`${startDate}T00:00:00.000Z`)),
            lte(trackingSessions.startedAt, new Date(`${endDate}T23:59:59.999Z`))
          )
        )
        .groupBy(trackingSessions.utmCampaign);

      for (const row of sessionRows) {
        if (row.utmCampaign) {
          visitorsByUtm.set(row.utmCampaign, Number(row.visitors) || 0);
        }
      }
    }

    return filtered.map((c) => {
      const daily = dailyByCampaign.get(c.id);
      const hasDaily = daily !== undefined;
      const spend = hasDaily ? daily!.spend : toNumber(c.spend);
      const impressions = hasDaily ? daily!.impressions : 0;
      const clicks = hasDaily ? daily!.clicks : 0;
      const crm = leadsByCampaign.get(c.id) ?? {
        leads: 0,
        quoted: 0,
        submitted: 0,
        won: 0,
      };
      const visitors =
        c.utmCampaign != null ? (visitorsByUtm.get(c.utmCampaign) ?? 0) : 0;

      const ctr = safeRatio(clicks * 100, impressions);
      const cpc = safeRatio(spend, clicks);

      return {
        campaignId: c.id,
        name: c.name,
        platform: c.platform,
        status: c.status,
        currency: c.currency,
        spend,
        impressions,
        clicks,
        ctr,
        cpc,
        visitors,
        leads: crm.leads,
        quoted: crm.quoted,
        submitted: crm.submitted,
        won: crm.won,
        cpl: safeRatio(spend, crm.leads),
        costPerQuoted: safeRatio(spend, crm.quoted),
        costPerSubmitted: safeRatio(spend, crm.submitted),
        costPerWon: safeRatio(spend, crm.won),
      };
    });
  } catch {
    return [];
  }
}

export async function getCampaignPerformanceDetail(input: {
  orgId: string;
  campaignId: string;
  dateRange: DateRange;
}): Promise<CampaignDetailPerformance | null> {
  if (!isDbConfigured()) return null;

  try {
    const campaign = await db.query.campaigns.findFirst({
      where: and(
        eq(campaigns.id, input.campaignId),
        eq(campaigns.organizationId, input.orgId)
      ),
      columns: { id: true },
    });
    if (!campaign) return null;

    const list = await getCampaignPerformanceList({
      orgId: input.orgId,
      platform: "TODAS",
      dateRange: input.dateRange,
    });
    const base = list.find((r) => r.campaignId === input.campaignId);
    if (!base) return null;

    let daily: CampaignDetailPerformance["daily"] = [];
    try {
      const dailyRaw = await db
        .select({
          date: campaignDailyMetrics.date,
          spend: sql<string>`coalesce(sum(${campaignDailyMetrics.spend}), 0)`,
          impressions: sql<number>`coalesce(sum(${campaignDailyMetrics.impressions}), 0)`,
          clicks: sql<number>`coalesce(sum(${campaignDailyMetrics.clicks}), 0)`,
        })
        .from(campaignDailyMetrics)
        .where(
          and(
            eq(campaignDailyMetrics.campaignId, input.campaignId),
            gte(campaignDailyMetrics.date, input.dateRange.startDate),
            lte(campaignDailyMetrics.date, input.dateRange.endDate)
          )
        )
        .groupBy(campaignDailyMetrics.date)
        .orderBy(campaignDailyMetrics.date);

      daily = dailyRaw.map((d) => ({
        date: d.date,
        spend: toNumber(d.spend),
        impressions: Number(d.impressions) || 0,
        clicks: Number(d.clicks) || 0,
      }));
    } catch {
      daily = [];
    }

    return {
      ...base,
      daily,
      funnel: {
        clicks: base.clicks,
        visitors: base.visitors,
        leads: base.leads,
        quoted: base.quoted,
        submitted: base.submitted,
        won: base.won,
      },
    };
  } catch {
    return null;
  }
}

/** Format nullable efficiency metric for UI (— when null). */
export function formatMetricOrDash(
  value: number | null | undefined,
  opts?: { currency?: Currency; percent?: boolean; digits?: number }
): string {
  if (value == null || Number.isNaN(value)) return "—";
  if (opts?.percent) {
    return `${value.toFixed(opts.digits ?? 2)}%`;
  }
  if (opts?.currency) {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: opts.currency,
      maximumFractionDigits: opts.digits ?? 0,
    }).format(value);
  }
  return new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: opts?.digits ?? 0,
  }).format(value);
}
