export const ADS_CONSENT_STORAGE_KEY = "onlinesalud_ads_consent";
export type AdsConsentChoice = "granted" | "denied";

type Listener = () => void;
type AdsStore = { preferencesOpen: boolean; listeners: Set<Listener> };

/** One store even if the client bundle evaluates this module more than once. */
function adsStore(): AdsStore {
  const g = globalThis as typeof globalThis & { __osAdsStore?: AdsStore };
  g.__osAdsStore ??= { preferencesOpen: false, listeners: new Set() };
  return g.__osAdsStore;
}

function emitAdsConsent() {
  for (const listener of adsStore().listeners) listener();
}

export function subscribeAdsConsent(listener: Listener): () => void {
  const { listeners } = adsStore();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAdsConsentSnapshot(): AdsConsentChoice | null {
  if (typeof window === "undefined") return null;
  try {
    return readAdsConsent(window.localStorage);
  } catch {
    return null;
  }
}

export function getAdsConsentServerSnapshot(): AdsConsentChoice | null {
  return null;
}

/** Primitive snapshot so React can compare it without a new object each read. */
export function getAdsConsentBannerSnapshot(): string {
  const choice = getAdsConsentSnapshot();
  const open = adsStore().preferencesOpen || choice === null;
  return `${choice ?? "unset"}:${open ? "1" : "0"}`;
}

/** Matches a browser that has not chosen yet, so the banner is in the first HTML. */
export function getAdsConsentBannerServerSnapshot(): string {
  return "unset:1";
}

export function parseAdsConsentBanner(snapshot: string): { choice: AdsConsentChoice | null; open: boolean } {
  const [choice, open] = snapshot.split(":");
  return {
    choice: choice === "granted" || choice === "denied" ? choice : null,
    open: open === "1",
  };
}

export function saveAdsConsent(choice: AdsConsentChoice): void {
  writeAdsConsent(window.localStorage, choice);
  adsStore().preferencesOpen = false;
  emitAdsConsent();
}

export function openAdsConsentPreferences(): void {
  adsStore().preferencesOpen = true;
  emitAdsConsent();
}

export type TagIds = {
  gtmId?: string;
  ga4Id?: string;
  adsId?: string;
  adsLeadLabel?: string;
  pixelId?: string;
};

export type InquiryEmission = {
  gtagGenerateLead: boolean;
  googleAdsConversion: boolean;
  fbqLead: boolean;
  dataLayerInquiry: boolean;
};

export type ActionEmission = {
  gtag: boolean;
  fbq: boolean;
  dataLayer: boolean;
};

export type TagLoad = {
  gtm: boolean;
  gtag: boolean;
  pixel: boolean;
};

const inquiryOff: InquiryEmission = {
  gtagGenerateLead: false,
  googleAdsConversion: false,
  fbqLead: false,
  dataLayerInquiry: false,
};

export function readAdsConsent(storage: { getItem(key: string): string | null }): AdsConsentChoice | null {
  const value = storage.getItem(ADS_CONSENT_STORAGE_KEY);
  return value === "granted" || value === "denied" ? value : null;
}

export function writeAdsConsent(
  storage: { setItem(key: string, value: string): void },
  choice: AdsConsentChoice
): void {
  storage.setItem(ADS_CONSENT_STORAGE_KEY, choice);
}

/**
 * The form checkbox authorizes Opciones de Salud to contact the person.
 * Advertising measurement is a separate, explicit choice.
 */
export function advertisingConsentGranted(input: {
  contactAuthorized?: boolean;
  adsConsent?: boolean | null;
}): boolean {
  return input.adsConsent === true;
}

export function tagLoad(consent: AdsConsentChoice | null, ids: TagIds): TagLoad {
  if (consent !== "granted") return { gtm: false, gtag: false, pixel: false };
  if (ids.gtmId) return { gtm: true, gtag: false, pixel: false };
  return {
    gtm: false,
    gtag: Boolean(ids.ga4Id || ids.adsId),
    pixel: Boolean(ids.pixelId),
  };
}

/** GTM is the only container when it is configured, so a conversion is emitted once. */
export function inquiryEmission(consent: AdsConsentChoice | null, ids: TagIds): InquiryEmission {
  if (consent !== "granted") return inquiryOff;
  if (ids.gtmId) return { ...inquiryOff, dataLayerInquiry: true };
  return {
    gtagGenerateLead: Boolean(ids.ga4Id || ids.adsId),
    googleAdsConversion: Boolean(ids.adsId && ids.adsLeadLabel),
    fbqLead: Boolean(ids.pixelId),
    dataLayerInquiry: false,
  };
}

export function actionEmission(consent: AdsConsentChoice | null, ids: TagIds): ActionEmission {
  if (consent !== "granted") return { gtag: false, fbq: false, dataLayer: false };
  if (ids.gtmId) return { gtag: false, fbq: false, dataLayer: true };
  return {
    gtag: Boolean(ids.ga4Id || ids.adsId),
    fbq: Boolean(ids.pixelId),
    dataLayer: false,
  };
}

export type CapiDecision =
  | { action: "skip"; reason: "ads consent not granted" | "credentials missing" }
  | { action: "send" };

export function capiDecision(input: {
  adsConsent?: boolean | null;
  pixelId?: string;
  token?: string;
}): CapiDecision {
  if (input.adsConsent !== true) return { action: "skip", reason: "ads consent not granted" };
  if (!input.pixelId || !input.token) return { action: "skip", reason: "credentials missing" };
  return { action: "send" };
}

export type MeasurementSink = {
  gtag: (command: string, name: string, params?: unknown) => void;
  fbq: (command: string, name: string, params?: unknown, options?: unknown) => void;
  dataLayer: (event: Record<string, unknown>) => void;
};

export function deliverInquiry(
  emission: InquiryEmission,
  event: { operation: string; eventId?: string; adsSendTo?: string },
  sink: MeasurementSink
): void {
  const params = { operation: event.operation, form: "property_inquiry" };
  if (emission.gtagGenerateLead) {
    sink.gtag("event", "generate_lead", { ...params, event_id: event.eventId });
  }
  if (emission.googleAdsConversion && event.adsSendTo) {
    sink.gtag("event", "conversion", { send_to: event.adsSendTo, event_id: event.eventId });
  }
  if (emission.fbqLead) {
    sink.fbq("track", "Lead", params, event.eventId ? { eventID: event.eventId } : undefined);
  }
  if (emission.dataLayerInquiry) {
    sink.dataLayer({ event: "inquiry_accepted", ...params, event_id: event.eventId });
  }
}

export function deliverAction(
  emission: ActionEmission,
  event: { action: "whatsapp_click" | "phone_click"; operation: string },
  sink: MeasurementSink
): void {
  const params = { action: event.action, operation: event.operation };
  if (emission.gtag) sink.gtag("event", event.action, params);
  if (emission.fbq) {
    sink.fbq("trackCustom", event.action === "whatsapp_click" ? "WhatsAppClick" : "PhoneClick", params);
  }
  if (emission.dataLayer) sink.dataLayer({ event: event.action, operation: event.operation });
}
