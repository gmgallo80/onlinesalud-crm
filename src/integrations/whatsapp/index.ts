import { env } from "@/lib/env";
import type { WhatsAppClient } from "./types";
import { MockWhatsAppClient } from "./mock-client";
import { LiveWhatsAppClient } from "./live-client";

/** Meta App Secret for webhook HMAC (canonical: META_APP_SECRET). */
export function resolveWhatsAppAppSecret(): string | undefined {
  return env.META_APP_SECRET || undefined;
}

export function getWhatsAppClient(): WhatsAppClient {
  if (
    env.WHATSAPP_MODE === "live" &&
    env.WHATSAPP_PHONE_NUMBER_ID &&
    env.WHATSAPP_ACCESS_TOKEN
  ) {
    return new LiveWhatsAppClient(
      env.WHATSAPP_PHONE_NUMBER_ID,
      env.WHATSAPP_ACCESS_TOKEN,
      env.WHATSAPP_VERIFY_TOKEN,
      resolveWhatsAppAppSecret(),
      env.WHATSAPP_GRAPH_API_VERSION
    );
  }
  return new MockWhatsAppClient(env.WHATSAPP_VERIFY_TOKEN);
}

export * from "./types";
export {
  extractWhatsAppPhoneNumberId,
  inboundBodyPlaceholder,
  parseCloudApiPayload,
  signMetaPayload,
  verifyMetaSignature,
} from "./parse-cloud-payload";
export {
  buildTemplateComponents,
  listTemplates,
  previewTemplate,
  resolveTemplate,
  WHATSAPP_TEMPLATE_KEYS,
} from "./templates";
