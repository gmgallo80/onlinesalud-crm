import { capiDecision } from "@/features/public-site/ads-consent";
import { env } from "@/lib/env";

/**
 * Meta Pixel (browser) + Conversions API stubs.
 * Live CAPI requires META_CAPI_ACCESS_TOKEN + META_PIXEL_ID.
 */

export type MetaEventName =
  | "PageView"
  | "Lead"
  | "Contact"
  | "Schedule"
  | "CompleteRegistration";

export async function sendMetaCapiEvent(params: {
  eventName: MetaEventName;
  eventId?: string;
  eventSourceUrl?: string;
  userData?: { email?: string; phone?: string; clientIp?: string; userAgent?: string };
  customData?: Record<string, unknown>;
  /** Explicit advertising consent. Contact-form authorization does not set this. */
  adsConsent?: boolean;
  /** Tests pass a fake fetch so a granted decision never reaches Meta. */
  fetchImpl?: typeof fetch;
  credentials?: { pixelId?: string; token?: string };
}): Promise<{ ok: boolean; mode: "skipped" | "sent" | "error"; detail?: string }> {
  const pixelId = params.credentials?.pixelId ?? env.META_PIXEL_ID ?? env.NEXT_PUBLIC_META_PIXEL_ID;
  const token = params.credentials?.token ?? env.META_CAPI_ACCESS_TOKEN;
  const decision = capiDecision({ adsConsent: params.adsConsent, pixelId, token });
  if (decision.action === "skip") {
    return { ok: true, mode: "skipped", detail: decision.reason };
  }

  const url = `https://graph.facebook.com/v21.0/${pixelId}/events`;
  const body = {
    data: [
      {
        event_name: params.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: params.eventId,
        event_source_url: params.eventSourceUrl,
        action_source: "website",
        user_data: {
          em: params.userData?.email ? [params.userData.email] : undefined,
          ph: params.userData?.phone ? [params.userData.phone] : undefined,
          client_ip_address: params.userData?.clientIp,
          client_user_agent: params.userData?.userAgent,
        },
        custom_data: params.customData,
      },
    ],
    access_token: token,
  };

  try {
    const res = await (params.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { ok: false, mode: "error", detail: await res.text() };
    }
    return { ok: true, mode: "sent" };
  } catch (e) {
    return { ok: false, mode: "error", detail: String(e) };
  }
}
