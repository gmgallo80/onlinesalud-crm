import { createHmac, timingSafeEqual } from "crypto";

import type {
  WhatsAppInboundMediaType,
  WhatsAppInboundMessage,
} from "./types";

const KNOWN_TYPES = new Set<WhatsAppInboundMediaType>([
  "text",
  "image",
  "document",
  "audio",
  "video",
  "sticker",
  "location",
  "contacts",
  "interactive",
  "button",
  "reaction",
  "unsupported",
]);

export function mapInboundType(raw: string | undefined): WhatsAppInboundMediaType {
  if (!raw) return "unknown";
  if (KNOWN_TYPES.has(raw as WhatsAppInboundMediaType)) {
    return raw as WhatsAppInboundMediaType;
  }
  return "unknown";
}

/** Human-readable placeholder for non-text inbound (Inbox must not break). */
export function inboundBodyPlaceholder(
  type: WhatsAppInboundMediaType,
  text?: string
): string | null {
  if (type === "text") return text ?? null;
  if (text?.trim()) return text;
  switch (type) {
    case "image":
      return "[Imagen recibida]";
    case "document":
      return "[Documento recibido]";
    case "audio":
      return "[Audio recibido]";
    case "video":
      return "[Video recibido]";
    case "sticker":
      return "[Sticker recibido]";
    case "location":
      return "[Ubicación recibida]";
    case "contacts":
      return "[Contacto recibido]";
    case "interactive":
      return "[Mensaje interactivo]";
    case "button":
      return "[Respuesta de botón]";
    case "reaction":
      return "[Reacción]";
    case "unsupported":
      return "[Mensaje no soportado]";
    default:
      return "[Mensaje recibido]";
  }
}

type CloudPayload = {
  entry?: {
    changes?: {
      value?: {
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: { profile?: { name?: string }; wa_id?: string }[];
        messages?: {
          id: string;
          from: string;
          timestamp: string;
          type: string;
          text?: { body: string };
          image?: { id: string };
          document?: { id: string };
          audio?: { id: string };
          video?: { id: string };
          sticker?: { id: string };
          button?: { text?: string; payload?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
          location?: { latitude?: number; longitude?: number; name?: string };
          reaction?: { emoji?: string; message_id?: string };
        }[];
        statuses?: {
          id: string;
          status: string;
          timestamp: string;
          recipient_id: string;
          errors?: { code?: number; title?: string; message?: string }[];
        }[];
      };
    }[];
  }[];
};

export function extractWhatsAppPhoneNumberId(payload: unknown): string | null {
  const p = payload as CloudPayload;
  for (const entry of p.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const id = change.value?.metadata?.phone_number_id;
      if (id) return id;
    }
  }
  return null;
}

/**
 * Parse Meta Cloud API webhook payload into normalized inbound events.
 * Shared by mock + live clients so behavior stays identical.
 */
export function parseCloudApiPayload(payload: unknown): WhatsAppInboundMessage[] {
  const p = payload as CloudPayload;
  const out: WhatsAppInboundMessage[] = [];

  for (const entry of p.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      const phoneNumberId = value.metadata?.phone_number_id;
      const profileByWaId = new Map<string, string>();
      for (const c of value.contacts ?? []) {
        if (c.wa_id && c.profile?.name) {
          profileByWaId.set(c.wa_id, c.profile.name);
        }
      }

      for (const msg of value.messages ?? []) {
        const type = mapInboundType(msg.type);
        let text = msg.text?.body;
        if (!text && msg.button?.text) text = msg.button.text;
        if (!text && msg.interactive?.button_reply?.title) {
          text = msg.interactive.button_reply.title;
        }
        if (!text && msg.interactive?.list_reply?.title) {
          text = msg.interactive.list_reply.title;
        }
        if (!text && msg.location?.name) text = msg.location.name;
        if (!text && msg.reaction?.emoji) text = msg.reaction.emoji;

        const mediaId =
          msg.image?.id ??
          msg.document?.id ??
          msg.audio?.id ??
          msg.video?.id ??
          msg.sticker?.id;

        out.push({
          waMessageId: msg.id,
          from: msg.from,
          timestamp: msg.timestamp,
          type,
          text,
          mediaId,
          profileName: profileByWaId.get(msg.from),
          phoneNumberId,
        });
      }

      for (const st of value.statuses ?? []) {
        out.push({
          waMessageId: st.id,
          from: st.recipient_id,
          timestamp: st.timestamp,
          type: "unknown",
          phoneNumberId,
          status: st.status as WhatsAppInboundMessage["status"],
          statusErrors: st.errors?.map((e) => ({
            code: e.code,
            title: e.title,
            message: e.message,
          })),
        });
      }
    }
  }

  return out;
}

/**
 * Validate X-Hub-Signature-256 over the raw request body (not re-serialized JSON).
 */
export function verifyMetaSignature(
  rawBody: string,
  signature: string | null,
  appSecret: string | undefined
): boolean {
  if (!appSecret) return false;
  if (!signature?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");
  const received = signature.slice("sha256=".length);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function signMetaPayload(rawBody: string, appSecret: string): string {
  const hex = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return `sha256=${hex}`;
}
