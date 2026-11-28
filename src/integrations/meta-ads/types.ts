/**
 * Meta Marketing API integration types.
 * Hierarchy: Campaign → Ad Set → Ad. UI focuses on Campaign first.
 */

export type MetaAdsSyncStatus =
  | "NOT_CONFIGURED"
  | "CONNECTED"
  | "SYNCING"
  | "OK"
  | "ERROR";

export interface MetaAdsDateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface ExternalMetaCampaign {
  externalCampaignId: string;
  name: string;
  status?: string | null;
}

export interface ExternalMetaAdSet {
  externalAdSetId: string;
  externalCampaignId: string;
  name: string;
  status?: string | null;
}

export interface ExternalMetaAd {
  externalAdId: string;
  externalCampaignId: string;
  externalAdSetId?: string | null;
  name: string;
  status?: string | null;
}

export interface ExternalCampaignDailyMetric {
  externalCampaignId: string;
  campaignName: string;
  date: string; // YYYY-MM-DD
  spend: number;
  impressions: number;
  clicks: number;
  reach?: number | null;
  ctr?: number | null;
  averageCpc?: number | null;
  conversions?: number | null;
  status?: string | null;
  currencyCode?: string | null;
}

export interface MetaAdsSyncResult {
  status: MetaAdsSyncStatus;
  message: string;
  campaignsSynced: number;
  adSetsSynced: number;
  adsSynced: number;
  metricsUpserted: number;
  campaigns: ExternalMetaCampaign[];
  adSets: ExternalMetaAdSet[];
  ads: ExternalMetaAd[];
  metrics: ExternalCampaignDailyMetric[];
  error?: string;
}

export interface MetaAdsCredentials {
  accessToken: string;
  adAccountId: string;
  appId?: string;
  appSecret?: string;
}

export interface MetaAdsClient {
  isConfigured(): boolean;
  syncCampaigns(
    orgId: string,
    dateRange?: MetaAdsDateRange
  ): Promise<MetaAdsSyncResult>;
}
