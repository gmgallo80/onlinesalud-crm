/**
 * Google Ads API integration types.
 * Commercial conversions stay in CRM — these are ad-platform metrics only.
 */

export type GoogleAdsSyncStatus =
  | "NOT_CONFIGURED"
  | "CONNECTED"
  | "SYNCING"
  | "OK"
  | "ERROR";

export interface GoogleAdsDateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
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

export interface GoogleAdsSyncResult {
  status: GoogleAdsSyncStatus;
  message: string;
  campaignsSynced: number;
  metricsUpserted: number;
  metrics: ExternalCampaignDailyMetric[];
  error?: string;
}

export interface GoogleAdsCredentials {
  developerToken: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  customerId: string;
  loginCustomerId?: string;
}

export interface GoogleAdsClient {
  isConfigured(): boolean;
  syncCampaigns(
    orgId: string,
    dateRange?: GoogleAdsDateRange
  ): Promise<GoogleAdsSyncResult>;
}
