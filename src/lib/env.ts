import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  NEXT_PUBLIC_ORG_SLUG: z.string().default("onlinesalud"),
  /** Contact email shown on the legal pages (privacy / data deletion). */
  NEXT_PUBLIC_LEGAL_EMAIL: z.string().optional(),

  // Auth.js
  AUTH_SECRET: z.string().optional(),

  // Demo auth — ONLY for local/dev (forced off in production)
  DEMO_AUTH_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  DEMO_AUTH_SECRET: z.string().default("onlinesalud-demo-secret-change-me"),

  // WhatsApp Cloud API
  WHATSAPP_MODE: z.enum(["mock", "live"]).default("mock"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().default("onlinesalud-wa-verify"),
  /**
   * Meta App Secret for X-Hub-Signature-256 (canonical name).
   * Required when WHATSAPP_MODE=live.
   */
  META_APP_SECRET: z.string().optional(),
  /** Graph API version, e.g. v21.0 */
  WHATSAPP_GRAPH_API_VERSION: z.string().default("v21.0"),

  // Meta
  META_PIXEL_ID: z.string().optional(),
  META_CAPI_ACCESS_TOKEN: z.string().optional(),
  NEXT_PUBLIC_META_PIXEL_ID: z.string().optional(),

  // Google (public tracking IDs only)
  NEXT_PUBLIC_GA4_ID: z.string().optional(),
  NEXT_PUBLIC_GTM_ID: z.string().optional(),
  NEXT_PUBLIC_GOOGLE_ADS_ID: z.string().optional(),
  /** Conversion label (AW-XXXX/label). Absent ⇒ no Google Ads conversion is sent. */
  NEXT_PUBLIC_GOOGLE_ADS_LEAD_LABEL: z.string().optional(),

  // Google Ads API (server-only — never NEXT_PUBLIC)
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
  GOOGLE_ADS_CLIENT_ID: z.string().optional(),
  GOOGLE_ADS_CLIENT_SECRET: z.string().optional(),
  GOOGLE_ADS_REFRESH_TOKEN: z.string().optional(),
  GOOGLE_ADS_CUSTOMER_ID: z.string().optional(),
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: z.string().optional(),

  // Meta Ads Marketing API (server-only — never NEXT_PUBLIC)
  META_ADS_ACCESS_TOKEN: z.string().optional(),
  META_ADS_AD_ACCOUNT_ID: z.string().optional(),
  META_ADS_APP_ID: z.string().optional(),
  META_ADS_APP_SECRET: z.string().optional(),

  // AI
  AI_PROVIDER: z.enum(["mock", "openai", "gemini"]).default("mock"),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  /** Economical default candidate — not connected until live provider authorized */
  AI_MODEL: z.string().default("gpt-5-nano"),
  AI_CLASSIFICATION_MODEL: z.string().optional(),
  AI_GENERATION_MODEL: z.string().optional(),
  /**
   * Explicit opt-in: allow MockAIProvider to run in NODE_ENV=production.
   * Default false — production never silently uses mock for auto-replies.
   */
  AI_ALLOW_MOCK_IN_PRODUCTION: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
  /** When true, WhatsApp inbound only enqueues; worker must process (production). */
  ASSISTANT_QUEUE_ONLY: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),

  // Email (SMTP). EMAIL_MODE=mock records the email in the CRM without sending it.
  EMAIL_MODE: z.enum(["mock", "smtp"]).default("mock"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  /** true = TLS from the start (port 465); false = STARTTLS (587). */
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /** Sender, e.g. "Opciones de Salud <ventas@onlinesalud.com.ar>". */
  EMAIL_FROM: z.string().optional(),
  /** Optional Reply-To. When empty, replies go to the seller's email if known. */
  EMAIL_REPLY_TO: z.string().optional(),

  // Google Calendar (agenda comercial). Independent from the CRM login.
  GOOGLE_CALENDAR_CLIENT_ID: z.string().optional(),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().optional(),
  /** 32 random bytes in base64 (`openssl rand -base64 32`). Seals OAuth tokens at rest. */
  GOOGLE_CALENDAR_TOKEN_KEY: z.string().optional(),
  GOOGLE_CALENDAR_ALLOWED_DOMAIN: z.string().default("onlinesalud.com.ar"),
  /** Push notifications are opt-in: polling alone keeps the agenda consistent. */
  GOOGLE_CALENDAR_PUSH_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),

});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("[env] Invalid environment", parsed.error.flatten().fieldErrors);
    return envSchema.parse({});
  }
  return parsed.data;
}

export const env = loadEnv();

/** Demo auth is never allowed in production, even if env says true. */
export function isDemoAuthAllowed(): boolean {
  if (env.NODE_ENV === "production") return false;
  return Boolean(env.DEMO_AUTH_ENABLED);
}

export function requireEnv(key: keyof Env): string {
  const value = env[key];
  if (value === undefined || value === "") {
    throw new Error(`Missing required env: ${key}`);
  }
  return String(value);
}
