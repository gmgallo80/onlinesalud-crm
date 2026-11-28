# Ads Integrations (Google Ads & Meta Ads)

Pending live API wiring. Providers return `NOT_CONFIGURED` until credentials are set, and never log secrets.

## Google Ads API

Server-only environment variables (never `NEXT_PUBLIC_*`):

| Variable | Required | Description |
|----------|----------|-------------|
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Yes | Developer token from Google Ads API Center |
| `GOOGLE_ADS_CLIENT_ID` | Yes | OAuth 2.0 client ID |
| `GOOGLE_ADS_CLIENT_SECRET` | Yes | OAuth 2.0 client secret |
| `GOOGLE_ADS_REFRESH_TOKEN` | Yes | Offline refresh token for the Ads user |
| `GOOGLE_ADS_CUSTOMER_ID` | Yes | Target customer ID (digits only, no dashes) |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | No | MCC / manager account ID when accessing a client account |

### Setup checklist (pending)

1. Create a Google Cloud OAuth client (Web or Desktop) and enable Google Ads API.
2. Obtain a developer token (test → standard as approved).
3. Authorize with the Ads user and store the refresh token server-side only.
4. Set `GOOGLE_ADS_CUSTOMER_ID` to the account to sync; set login customer ID if under an MCC.
5. Restart the app and use **Sincronizar ahora** on `/admin/campaigns`.

Sync endpoint: `POST /api/integrations/google-ads/sync` (ADMIN / MANAGER via `manage_integrations`; CONTACT_MANAGER and AGENT get 403).

Code: `src/integrations/google-ads/provider.ts` → `src/services/ads-sync.ts`.

## Meta Marketing API

Server-only environment variables:

| Variable | Required | Description |
|----------|----------|-------------|
| `META_ADS_ACCESS_TOKEN` | Yes | Long-lived user or system user token with ads read permissions |
| `META_ADS_AD_ACCOUNT_ID` | Yes | Ad account id (`act_…` or numeric; provider normalizes later) |
| `META_ADS_APP_ID` | No | App ID (useful for token debug / exchange) |
| `META_ADS_APP_SECRET` | No | App secret (server-only; never expose to browser) |

### Setup checklist (pending)

1. Create a Meta app with Marketing API access.
2. Grant `ads_read` (and related) to a system user or generate a long-lived token.
3. Set `META_ADS_AD_ACCOUNT_ID` for the ad account to sync.
4. Restart the app and use **Sincronizar ahora** on `/admin/campaigns`.

Sync endpoint: `POST /api/integrations/meta-ads/sync` (ADMIN / MANAGER via `manage_integrations`; CONTACT_MANAGER and AGENT get 403).

Code: `src/integrations/meta-ads/provider.ts` → `src/services/ads-sync.ts`.

## Behaviour notes

- Missing credentials → status `NOT_CONFIGURED`, clean Spanish message, UI does not crash.
- Successful stub sync (credentials present, API not fully wired) → status `OK`, no fake metrics invented.
- Daily metrics upsert into `campaign_daily_metrics`; CRM conversions always come from leads, not ad platforms.
- Activities logged: `campaign_sync_started` / `campaign_sync_completed` / `campaign_sync_failed` (no secrets in metadata).
