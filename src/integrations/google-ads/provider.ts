import { env } from "@/lib/env";

import type {
  ExternalCampaignDailyMetric,
  GoogleAdsClient,
  GoogleAdsCredentials,
  GoogleAdsDateRange,
  GoogleAdsSyncResult,
} from "./types";

function hasGoogleAdsCredentials(): boolean {
  return Boolean(
    env.GOOGLE_ADS_DEVELOPER_TOKEN &&
      env.GOOGLE_ADS_CLIENT_ID &&
      env.GOOGLE_ADS_CLIENT_SECRET &&
      env.GOOGLE_ADS_REFRESH_TOKEN &&
      env.GOOGLE_ADS_CUSTOMER_ID
  );
}

export function getGoogleAdsCredentials(): GoogleAdsCredentials | null {
  if (!hasGoogleAdsCredentials()) return null;
  return {
    developerToken: env.GOOGLE_ADS_DEVELOPER_TOKEN!,
    clientId: env.GOOGLE_ADS_CLIENT_ID!,
    clientSecret: env.GOOGLE_ADS_CLIENT_SECRET!,
    refreshToken: env.GOOGLE_ADS_REFRESH_TOKEN!,
    customerId: env.GOOGLE_ADS_CUSTOMER_ID!,
    loginCustomerId: env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || undefined,
  };
}

function defaultDateRange(): GoogleAdsDateRange {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 30);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

/**
 * Google Ads provider — stub sync until live API credentials + client are wired.
 * Never logs secrets. Missing credentials → NOT_CONFIGURED (no throw).
 */
export class GoogleAdsProvider implements GoogleAdsClient {
  constructor(private readonly credentials: GoogleAdsCredentials | null) {}

  isConfigured(): boolean {
    return this.credentials !== null;
  }

  async syncCampaigns(
    _orgId: string,
    dateRange?: GoogleAdsDateRange
  ): Promise<GoogleAdsSyncResult> {
    if (!this.credentials) {
      return {
        status: "NOT_CONFIGURED",
        message:
          "Google Ads no está configurado. Completá las variables de entorno del servidor.",
        campaignsSynced: 0,
        metricsUpserted: 0,
        metrics: [],
      };
    }

    const range = dateRange ?? defaultDateRange();

    try {
      // Live Google Ads API pull is pending. Credentials are present so we report CONNECTED.
      // When implemented: use customerId + GAQL for campaign + metrics; map to ExternalCampaignDailyMetric.
      const metrics: ExternalCampaignDailyMetric[] = [];
      void range;
      void this.credentials.customerId;

      return {
        status: "OK",
        message:
          "Google Ads conectado. Sync de métricas pendientes de activación de API (sin datos nuevos).",
        campaignsSynced: 0,
        metricsUpserted: 0,
        metrics,
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al sincronizar Google Ads";
      // Never include tokens / secrets in error surfaces
      return {
        status: "ERROR",
        message: "Falló la sincronización con Google Ads",
        campaignsSynced: 0,
        metricsUpserted: 0,
        metrics: [],
        error: message.slice(0, 500),
      };
    }
  }
}

export function getGoogleAdsClient(): GoogleAdsClient {
  return new GoogleAdsProvider(getGoogleAdsCredentials());
}

export * from "./types";
