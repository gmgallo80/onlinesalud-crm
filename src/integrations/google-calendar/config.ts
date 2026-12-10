import { env } from "@/lib/env";

export const SCOPE_CALENDAR_APP = "https://www.googleapis.com/auth/calendar.app.created";
export const SCOPE_FREEBUSY = "https://www.googleapis.com/auth/calendar.freebusy";
export const CONNECT_SCOPES = ["openid", "email", SCOPE_CALENDAR_APP] as const;
export const CRM_CALENDAR_NAME = "Opciones de Salud CRM";

export const CALLBACK_PATH = "/api/integrations/google-calendar/callback";
export const WEBHOOK_PATH = "/api/webhooks/google-calendar";

export type GoogleCalendarConfig = {
  clientId: string;
  clientSecret: string;
  tokenKey: string;
  allowedDomain: string;
  appUrl: string;
  redirectUri: string;
  /** Null when push notifications are disabled: the worker only polls. */
  webhookUrl: string | null;
};

export type ConfigResult = { ok: true; config: GoogleCalendarConfig } | { ok: false; missing: string[] };

type Source = {
  GOOGLE_CALENDAR_CLIENT_ID?: string;
  GOOGLE_CALENDAR_CLIENT_SECRET?: string;
  GOOGLE_CALENDAR_TOKEN_KEY?: string;
  GOOGLE_CALENDAR_ALLOWED_DOMAIN: string;
  GOOGLE_CALENDAR_PUSH_ENABLED?: boolean;
  NEXT_PUBLIC_APP_URL: string;
};

export function isValidTokenKey(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return Buffer.from(value, "base64").length === 32;
  } catch {
    return false;
  }
}

/** Never returns or logs secret values, only the names of missing variables. */
export function readGoogleCalendarConfig(source: Source = env): ConfigResult {
  const missing: string[] = [];
  if (!source.GOOGLE_CALENDAR_CLIENT_ID) missing.push("GOOGLE_CALENDAR_CLIENT_ID");
  if (!source.GOOGLE_CALENDAR_CLIENT_SECRET) missing.push("GOOGLE_CALENDAR_CLIENT_SECRET");
  if (!isValidTokenKey(source.GOOGLE_CALENDAR_TOKEN_KEY)) missing.push("GOOGLE_CALENDAR_TOKEN_KEY");
  const domain = source.GOOGLE_CALENDAR_ALLOWED_DOMAIN.trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) missing.push("GOOGLE_CALENDAR_ALLOWED_DOMAIN");
  if (missing.length) return { ok: false, missing };
  const appUrl = source.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    ok: true,
    config: {
      clientId: source.GOOGLE_CALENDAR_CLIENT_ID!,
      clientSecret: source.GOOGLE_CALENDAR_CLIENT_SECRET!,
      tokenKey: source.GOOGLE_CALENDAR_TOKEN_KEY!,
      allowedDomain: domain,
      appUrl,
      redirectUri: `${appUrl}${CALLBACK_PATH}`,
      // Google only delivers notifications to HTTPS endpoints with a valid certificate.
      webhookUrl: source.GOOGLE_CALENDAR_PUSH_ENABLED && appUrl.startsWith("https://") ? `${appUrl}${WEBHOOK_PATH}` : null,
    },
  };
}
