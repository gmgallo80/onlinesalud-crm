import { env } from "@/lib/env";

import type {
  ExternalCampaignDailyMetric,
  ExternalMetaAd,
  ExternalMetaAdSet,
  ExternalMetaCampaign,
  MetaAdsClient,
  MetaAdsCredentials,
  MetaAdsDateRange,
  MetaAdsSyncResult,
} from "./types";

function hasMetaAdsCredentials(): boolean {
  return Boolean(env.META_ADS_ACCESS_TOKEN && env.META_ADS_AD_ACCOUNT_ID);
}

export function getMetaAdsCredentials(): MetaAdsCredentials | null {
  if (!hasMetaAdsCredentials()) return null;
  return {
    accessToken: env.META_ADS_ACCESS_TOKEN!,
    adAccountId: env.META_ADS_AD_ACCOUNT_ID!,
    appId: env.META_ADS_APP_ID || undefined,
    appSecret: env.META_ADS_APP_SECRET || undefined,
  };
}

function defaultDateRange(): MetaAdsDateRange {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 30);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

/**
 * Meta Ads provider — stub sync until live Marketing API is wired.
 * Never logs secrets. Missing credentials → NOT_CONFIGURED (no throw).
 */
export class MetaAdsProvider implements MetaAdsClient {
  constructor(private readonly credentials: MetaAdsCredentials | null) {}

  isConfigured(): boolean {
    return this.credentials !== null;
  }

  async syncCampaigns(
    _orgId: string,
    dateRange?: MetaAdsDateRange
  ): Promise<MetaAdsSyncResult> {
    if (!this.credentials) {
      return {
        status: "NOT_CONFIGURED",
        message:
          "Meta Ads no está configurado. Completá las variables de entorno del servidor.",
        campaignsSynced: 0,
        adSetsSynced: 0,
        adsSynced: 0,
        metricsUpserted: 0,
        campaigns: [],
        adSets: [],
        ads: [],
        metrics: [],
      };
    }

    const range = dateRange ?? defaultDateRange();

    try {
      // Live Meta Marketing API pull is pending.
      // When implemented: GET /act_{id}/campaigns + insights; map Campaign / Ad Set / Ad.
      const campaigns: ExternalMetaCampaign[] = [];
      const adSets: ExternalMetaAdSet[] = [];
      const ads: ExternalMetaAd[] = [];
      const metrics: ExternalCampaignDailyMetric[] = [];
      void range;
      void this.credentials.adAccountId;

      return {
        status: "OK",
        message:
          "Meta Ads conectado. Sync de métricas pendientes de activación de API (sin datos nuevos).",
        campaignsSynced: 0,
        adSetsSynced: 0,
        adsSynced: 0,
        metricsUpserted: 0,
        campaigns,
        adSets,
        ads,
        metrics,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al sincronizar Meta Ads";
      return {
        status: "ERROR",
        message: "Falló la sincronización con Meta Ads",
        campaignsSynced: 0,
        adSetsSynced: 0,
        adsSynced: 0,
        metricsUpserted: 0,
        campaigns: [],
        adSets: [],
        ads: [],
        metrics: [],
        error: message.slice(0, 500),
      };
    }
  }
}

export function getMetaAdsClient(): MetaAdsClient {
  return new MetaAdsProvider(getMetaAdsCredentials());
}

export * from "./types";
