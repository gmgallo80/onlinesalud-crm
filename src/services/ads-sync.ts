import { and, eq, sql } from "drizzle-orm";

import { db, isDbConfigured } from "@/db";
import {
  adSyncStates,
  campaignAdSets,
  campaignAds,
  campaignDailyMetrics,
  campaigns,
} from "@/db/schema";
import { getGoogleAdsClient } from "@/integrations/google-ads";
import type { ExternalCampaignDailyMetric as GoogleMetric } from "@/integrations/google-ads";
import { getMetaAdsClient } from "@/integrations/meta-ads";
import type {
  ExternalCampaignDailyMetric as MetaMetric,
  ExternalMetaAd,
  ExternalMetaAdSet,
  ExternalMetaCampaign,
} from "@/integrations/meta-ads";
import { logActivity } from "@/services/activities";

export type AdProviderKey = "GOOGLE_ADS" | "META_ADS";

export interface AdsSyncRunResult {
  ok: boolean;
  status: "NOT_CONFIGURED" | "CONNECTED" | "SYNCING" | "OK" | "ERROR";
  message: string;
  campaignsSynced: number;
  metricsUpserted: number;
  error?: string;
}

async function upsertSyncState(input: {
  orgId: string;
  provider: AdProviderKey;
  status: AdsSyncRunResult["status"];
  lastError?: string | null;
  markSynced?: boolean;
}) {
  if (!isDbConfigured()) return;

  const now = new Date();
  await db
    .insert(adSyncStates)
    .values({
      organizationId: input.orgId,
      provider: input.provider,
      status: input.status,
      lastError: input.lastError ?? null,
      lastSyncAt: input.markSynced ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [adSyncStates.organizationId, adSyncStates.provider],
      set: {
        status: input.status,
        lastError: input.lastError ?? null,
        ...(input.markSynced ? { lastSyncAt: now } : {}),
        updatedAt: now,
      },
    });
}

async function ensureCampaignFromExternal(input: {
  orgId: string;
  platform: "GOOGLE" | "META";
  externalCampaignId: string;
  name: string;
  status?: string | null;
}): Promise<string> {
  const existing = await db.query.campaigns.findFirst({
    where: and(
      eq(campaigns.organizationId, input.orgId),
      eq(campaigns.externalCampaignId, input.externalCampaignId)
    ),
    columns: { id: true },
  });

  if (existing) {
    await db
      .update(campaigns)
      .set({
        name: input.name,
        updatedAt: new Date(),
        ...(mapExternalStatus(input.status)
          ? { status: mapExternalStatus(input.status)! }
          : {}),
      })
      .where(eq(campaigns.id, existing.id));
    return existing.id;
  }

  const [row] = await db
    .insert(campaigns)
    .values({
      organizationId: input.orgId,
      name: input.name,
      platform: input.platform,
      externalCampaignId: input.externalCampaignId,
      status: mapExternalStatus(input.status) ?? "ACTIVE",
      spend: "0",
      currency: "ARS",
    })
    .returning({ id: campaigns.id });

  return row.id;
}

function mapExternalStatus(
  status?: string | null
): "DRAFT" | "ACTIVE" | "PAUSED" | "ENDED" | null {
  if (!status) return null;
  const s = status.toUpperCase();
  if (s.includes("PAUSE") || s === "PAUSED") return "PAUSED";
  if (s.includes("END") || s === "REMOVED" || s === "DELETED") return "ENDED";
  if (s.includes("DRAFT") || s === "PENDING") return "DRAFT";
  if (s.includes("ACTIVE") || s === "ENABLED") return "ACTIVE";
  return null;
}

async function upsertDailyMetrics(input: {
  orgId: string;
  campaignId: string;
  source: "GOOGLE" | "META";
  metric: GoogleMetric | MetaMetric;
}) {
  const m = input.metric;
  const spend = String(m.spend ?? 0);
  const impressions = Math.max(0, Math.floor(m.impressions ?? 0));
  const clicks = Math.max(0, Math.floor(m.clicks ?? 0));
  const now = new Date();

  await db
    .insert(campaignDailyMetrics)
    .values({
      organizationId: input.orgId,
      campaignId: input.campaignId,
      date: m.date,
      spend,
      impressions,
      clicks,
      reach: m.reach ?? null,
      ctr: m.ctr != null ? String(m.ctr) : null,
      averageCpc: m.averageCpc != null ? String(m.averageCpc) : null,
      conversions: m.conversions != null ? String(m.conversions) : null,
      source: input.source,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        campaignDailyMetrics.campaignId,
        campaignDailyMetrics.date,
        campaignDailyMetrics.source,
      ],
      set: {
        spend,
        impressions,
        clicks,
        reach: m.reach ?? null,
        ctr: m.ctr != null ? String(m.ctr) : null,
        averageCpc: m.averageCpc != null ? String(m.averageCpc) : null,
        conversions: m.conversions != null ? String(m.conversions) : null,
        updatedAt: now,
      },
    });

  // Keep campaigns.spend in sync as sum of daily metrics for this campaign+source
  const [agg] = await db
    .select({
      total: sql<string>`coalesce(sum(${campaignDailyMetrics.spend}), 0)`,
    })
    .from(campaignDailyMetrics)
    .where(eq(campaignDailyMetrics.campaignId, input.campaignId));

  if (agg) {
    await db
      .update(campaigns)
      .set({ spend: String(agg.total), updatedAt: now })
      .where(eq(campaigns.id, input.campaignId));
  }
}

async function persistExternalMetrics(input: {
  orgId: string;
  platform: "GOOGLE" | "META";
  source: "GOOGLE" | "META";
  metrics: Array<GoogleMetric | MetaMetric>;
}): Promise<{ campaignsSynced: number; metricsUpserted: number }> {
  const campaignIds = new Set<string>();
  let metricsUpserted = 0;

  for (const metric of input.metrics) {
    const campaignId = await ensureCampaignFromExternal({
      orgId: input.orgId,
      platform: input.platform,
      externalCampaignId: metric.externalCampaignId,
      name: metric.campaignName,
      status: metric.status,
    });
    campaignIds.add(campaignId);
    await upsertDailyMetrics({
      orgId: input.orgId,
      campaignId,
      source: input.source,
      metric,
    });
    metricsUpserted += 1;
  }

  return { campaignsSynced: campaignIds.size, metricsUpserted };
}

async function persistMetaHierarchy(input: {
  orgId: string;
  campaigns: ExternalMetaCampaign[];
  adSets: ExternalMetaAdSet[];
  ads: ExternalMetaAd[];
}): Promise<{ campaignsSynced: number; adSetsSynced: number; adsSynced: number }> {
  const campaignIdByExternal = new Map<string, string>();

  for (const c of input.campaigns) {
    const id = await ensureCampaignFromExternal({
      orgId: input.orgId,
      platform: "META",
      externalCampaignId: c.externalCampaignId,
      name: c.name,
      status: c.status,
    });
    campaignIdByExternal.set(c.externalCampaignId, id);
  }

  const adSetIdByExternal = new Map<string, string>();
  let adSetsSynced = 0;

  for (const adSet of input.adSets) {
    let campaignId = campaignIdByExternal.get(adSet.externalCampaignId);
    if (!campaignId) {
      campaignId = await ensureCampaignFromExternal({
        orgId: input.orgId,
        platform: "META",
        externalCampaignId: adSet.externalCampaignId,
        name: adSet.name,
        status: adSet.status,
      });
      campaignIdByExternal.set(adSet.externalCampaignId, campaignId);
    }

    const existing = await db.query.campaignAdSets.findFirst({
      where: and(
        eq(campaignAdSets.organizationId, input.orgId),
        eq(campaignAdSets.externalAdSetId, adSet.externalAdSetId)
      ),
      columns: { id: true },
    });

    if (existing) {
      await db
        .update(campaignAdSets)
        .set({
          name: adSet.name,
          status: adSet.status ?? null,
          campaignId,
          updatedAt: new Date(),
        })
        .where(eq(campaignAdSets.id, existing.id));
      adSetIdByExternal.set(adSet.externalAdSetId, existing.id);
    } else {
      const [row] = await db
        .insert(campaignAdSets)
        .values({
          organizationId: input.orgId,
          campaignId,
          externalAdSetId: adSet.externalAdSetId,
          name: adSet.name,
          status: adSet.status ?? null,
        })
        .returning({ id: campaignAdSets.id });
      adSetIdByExternal.set(adSet.externalAdSetId, row.id);
    }
    adSetsSynced += 1;
  }

  let adsSynced = 0;
  for (const ad of input.ads) {
    let campaignId = campaignIdByExternal.get(ad.externalCampaignId);
    if (!campaignId) {
      campaignId = await ensureCampaignFromExternal({
        orgId: input.orgId,
        platform: "META",
        externalCampaignId: ad.externalCampaignId,
        name: ad.name,
        status: ad.status,
      });
      campaignIdByExternal.set(ad.externalCampaignId, campaignId);
    }

    const adSetId = ad.externalAdSetId
      ? (adSetIdByExternal.get(ad.externalAdSetId) ?? null)
      : null;

    const existing = await db.query.campaignAds.findFirst({
      where: and(
        eq(campaignAds.organizationId, input.orgId),
        eq(campaignAds.externalAdId, ad.externalAdId)
      ),
      columns: { id: true },
    });

    if (existing) {
      await db
        .update(campaignAds)
        .set({
          name: ad.name,
          status: ad.status ?? null,
          campaignId,
          adSetId,
          updatedAt: new Date(),
        })
        .where(eq(campaignAds.id, existing.id));
    } else {
      await db.insert(campaignAds).values({
        organizationId: input.orgId,
        campaignId,
        adSetId,
        externalAdId: ad.externalAdId,
        name: ad.name,
        status: ad.status ?? null,
      });
    }
    adsSynced += 1;
  }

  return {
    campaignsSynced: campaignIdByExternal.size,
    adSetsSynced,
    adsSynced,
  };
}

export async function runGoogleAdsSync(
  orgId: string,
  actorUserId?: string | null
): Promise<AdsSyncRunResult> {
  if (!isDbConfigured()) {
    return {
      ok: false,
      status: "ERROR",
      message: "Base de datos no configurada",
      campaignsSynced: 0,
      metricsUpserted: 0,
    };
  }

  const client = getGoogleAdsClient();

  await logActivity(db, {
    organizationId: orgId,
    actorUserId: actorUserId ?? null,
    type: "campaign_sync_started",
    description: "Sincronización Google Ads iniciada",
    metadata: { provider: "GOOGLE_ADS" },
  });

  if (!client.isConfigured()) {
    await upsertSyncState({
      orgId,
      provider: "GOOGLE_ADS",
      status: "NOT_CONFIGURED",
      lastError: "Credenciales de Google Ads no configuradas",
    });
    await logActivity(db, {
      organizationId: orgId,
      actorUserId: actorUserId ?? null,
      type: "campaign_sync_failed",
      description: "Google Ads no configurado",
      metadata: { provider: "GOOGLE_ADS", reason: "NOT_CONFIGURED" },
    });
    return {
      ok: false,
      status: "NOT_CONFIGURED",
      message:
        "Google Ads no está configurado. Completá las variables de entorno del servidor.",
      campaignsSynced: 0,
      metricsUpserted: 0,
    };
  }

  await upsertSyncState({
    orgId,
    provider: "GOOGLE_ADS",
    status: "SYNCING",
    lastError: null,
  });

  try {
    const result = await client.syncCampaigns(orgId);

    if (result.status === "NOT_CONFIGURED") {
      await upsertSyncState({
        orgId,
        provider: "GOOGLE_ADS",
        status: "NOT_CONFIGURED",
        lastError: result.message,
      });
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_failed",
        description: "Google Ads no configurado",
        metadata: { provider: "GOOGLE_ADS", reason: "NOT_CONFIGURED" },
      });
      return {
        ok: false,
        status: "NOT_CONFIGURED",
        message: result.message,
        campaignsSynced: 0,
        metricsUpserted: 0,
      };
    }

    const persisted = await persistExternalMetrics({
      orgId,
      platform: "GOOGLE",
      source: "GOOGLE",
      metrics: result.metrics,
    });

    const status: AdsSyncRunResult["status"] =
      result.status === "ERROR" ? "ERROR" : "OK";
    await upsertSyncState({
      orgId,
      provider: "GOOGLE_ADS",
      status,
      lastError: result.error ?? null,
      markSynced: status === "OK",
    });

    if (status === "OK") {
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_completed",
        description: "Sincronización Google Ads completada",
        metadata: {
          provider: "GOOGLE_ADS",
          campaignsSynced: persisted.campaignsSynced,
          metricsUpserted: persisted.metricsUpserted,
        },
      });
    } else {
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_failed",
        description: "Sincronización Google Ads falló",
        metadata: { provider: "GOOGLE_ADS", error: result.error },
      });
    }

    return {
      ok: status === "OK",
      status,
      message: result.message,
      campaignsSynced: persisted.campaignsSynced,
      metricsUpserted: persisted.metricsUpserted,
      error: result.error,
    };
  } catch (err) {
    const error =
      err instanceof Error ? err.message.slice(0, 500) : "Error desconocido";
    await upsertSyncState({
      orgId,
      provider: "GOOGLE_ADS",
      status: "ERROR",
      lastError: error,
    });
    await logActivity(db, {
      organizationId: orgId,
      actorUserId: actorUserId ?? null,
      type: "campaign_sync_failed",
      description: "Sincronización Google Ads falló",
      metadata: { provider: "GOOGLE_ADS", error },
    });
    return {
      ok: false,
      status: "ERROR",
      message: "Falló la sincronización con Google Ads",
      campaignsSynced: 0,
      metricsUpserted: 0,
      error,
    };
  }
}

export async function runMetaAdsSync(
  orgId: string,
  actorUserId?: string | null
): Promise<AdsSyncRunResult> {
  if (!isDbConfigured()) {
    return {
      ok: false,
      status: "ERROR",
      message: "Base de datos no configurada",
      campaignsSynced: 0,
      metricsUpserted: 0,
    };
  }

  const client = getMetaAdsClient();

  await logActivity(db, {
    organizationId: orgId,
    actorUserId: actorUserId ?? null,
    type: "campaign_sync_started",
    description: "Sincronización Meta Ads iniciada",
    metadata: { provider: "META_ADS" },
  });

  if (!client.isConfigured()) {
    await upsertSyncState({
      orgId,
      provider: "META_ADS",
      status: "NOT_CONFIGURED",
      lastError: "Credenciales de Meta Ads no configuradas",
    });
    await logActivity(db, {
      organizationId: orgId,
      actorUserId: actorUserId ?? null,
      type: "campaign_sync_failed",
      description: "Meta Ads no configurado",
      metadata: { provider: "META_ADS", reason: "NOT_CONFIGURED" },
    });
    return {
      ok: false,
      status: "NOT_CONFIGURED",
      message:
        "Meta Ads no está configurado. Completá las variables de entorno del servidor.",
      campaignsSynced: 0,
      metricsUpserted: 0,
    };
  }

  await upsertSyncState({
    orgId,
    provider: "META_ADS",
    status: "SYNCING",
    lastError: null,
  });

  try {
    const result = await client.syncCampaigns(orgId);

    if (result.status === "NOT_CONFIGURED") {
      await upsertSyncState({
        orgId,
        provider: "META_ADS",
        status: "NOT_CONFIGURED",
        lastError: result.message,
      });
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_failed",
        description: "Meta Ads no configurado",
        metadata: { provider: "META_ADS", reason: "NOT_CONFIGURED" },
      });
      return {
        ok: false,
        status: "NOT_CONFIGURED",
        message: result.message,
        campaignsSynced: 0,
        metricsUpserted: 0,
      };
    }

    const hierarchy = await persistMetaHierarchy({
      orgId,
      campaigns: result.campaigns,
      adSets: result.adSets,
      ads: result.ads,
    });
    const persisted = await persistExternalMetrics({
      orgId,
      platform: "META",
      source: "META",
      metrics: result.metrics,
    });

    const campaignsSynced = Math.max(
      hierarchy.campaignsSynced,
      persisted.campaignsSynced
    );
    const status: AdsSyncRunResult["status"] =
      result.status === "ERROR" ? "ERROR" : "OK";
    await upsertSyncState({
      orgId,
      provider: "META_ADS",
      status,
      lastError: result.error ?? null,
      markSynced: status === "OK",
    });

    if (status === "OK") {
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_completed",
        description: "Sincronización Meta Ads completada",
        metadata: {
          provider: "META_ADS",
          campaignsSynced,
          metricsUpserted: persisted.metricsUpserted,
          adSetsSynced: hierarchy.adSetsSynced,
          adsSynced: hierarchy.adsSynced,
        },
      });
    } else {
      await logActivity(db, {
        organizationId: orgId,
        actorUserId: actorUserId ?? null,
        type: "campaign_sync_failed",
        description: "Sincronización Meta Ads falló",
        metadata: { provider: "META_ADS", error: result.error },
      });
    }

    return {
      ok: status === "OK",
      status,
      message: result.message,
      campaignsSynced,
      metricsUpserted: persisted.metricsUpserted,
      error: result.error,
    };
  } catch (err) {
    const error =
      err instanceof Error ? err.message.slice(0, 500) : "Error desconocido";
    await upsertSyncState({
      orgId,
      provider: "META_ADS",
      status: "ERROR",
      lastError: error,
    });
    await logActivity(db, {
      organizationId: orgId,
      actorUserId: actorUserId ?? null,
      type: "campaign_sync_failed",
      description: "Sincronización Meta Ads falló",
      metadata: { provider: "META_ADS", error },
    });
    return {
      ok: false,
      status: "ERROR",
      message: "Falló la sincronización con Meta Ads",
      campaignsSynced: 0,
      metricsUpserted: 0,
      error,
    };
  }
}

export async function getAdSyncStates(orgId: string) {
  if (!isDbConfigured()) {
    return {
      GOOGLE_ADS: null as null | typeof adSyncStates.$inferSelect,
      META_ADS: null as null | typeof adSyncStates.$inferSelect,
    };
  }

  try {
    const rows = await db
      .select()
      .from(adSyncStates)
      .where(eq(adSyncStates.organizationId, orgId));

    return {
      GOOGLE_ADS: rows.find((r) => r.provider === "GOOGLE_ADS") ?? null,
      META_ADS: rows.find((r) => r.provider === "META_ADS") ?? null,
    };
  } catch {
    return { GOOGLE_ADS: null, META_ADS: null };
  }
}
