import { logger } from "@/lib/logger";
import {
  parseCloudApiPayload,
  verifyMetaSignature,
} from "./parse-cloud-payload";
import type {
  WhatsAppClient,
  WhatsAppInboundMessage,
  WhatsAppSendDocumentParams,
  WhatsAppSendResult,
  WhatsAppSendTemplateParams,
  WhatsAppSendTextParams,
} from "./types";
/** WhatsApp Cloud API limit for a document upload. */
const WHATSAPP_DOCUMENT_MAX_BYTES = 100 * 1024 * 1024;

const DEFAULT_TIMEOUT_MS = 15_000;

function sanitizeGraphError(raw: unknown, status: number): {
  errorCode: string;
  errorMessage: string;
} {
  const err = (raw as { error?: { code?: number; message?: string; type?: string } })
    ?.error;
  const code = err?.code != null ? String(err.code) : `http_${status}`;
  const message = (err?.message ?? `WhatsApp Graph error ${status}`).slice(0, 200);
  return { errorCode: code, errorMessage: message };
}

export class LiveWhatsAppClient implements WhatsAppClient {
  readonly mode = "live" as const;

  constructor(
    private phoneNumberId: string,
    private accessToken: string,
    private verifyToken: string,
    private appSecret: string | undefined,
    private graphApiVersion: string = "v21.0"
  ) {}

  private messagesUrl(): string {
    const version = this.graphApiVersion.replace(/^\/*/, "");
    return `https://graph.facebook.com/${version}/${this.phoneNumberId}/messages`;
  }

  private async postMessage(
    body: Record<string, unknown>,
    logEvent: string
  ): Promise<WhatsAppSendResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
      const res = await fetch(this.messagesUrl(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const raw = await res.json().catch(() => ({}));
      if (!res.ok) {
        const { errorCode, errorMessage } = sanitizeGraphError(raw, res.status);
        logger.error(logEvent, {
          httpStatus: res.status,
          errorCode,
          phoneNumberId: this.phoneNumberId,
        });
        return {
          messageId: "",
          status: "failed",
          raw: { httpStatus: res.status, errorCode },
          errorCode,
          errorMessage,
        };
      }

      const messageId =
        (raw as { messages?: { id: string }[] }).messages?.[0]?.id ?? "";
      logger.info("whatsapp.send.success", {
        phoneNumberId: this.phoneNumberId,
        providerMessageId: messageId || undefined,
      });
      return { messageId, status: "sent", raw };
    } catch (e) {
      const aborted = e instanceof Error && e.name === "AbortError";
      const errorCode = aborted ? "timeout" : "network_error";
      const errorMessage = aborted
        ? "Timeout al contactar WhatsApp Cloud API"
        : "Error de red al contactar WhatsApp Cloud API";
      logger.error(logEvent, {
        errorCode,
        phoneNumberId: this.phoneNumberId,
      });
      return {
        messageId: "",
        status: "failed",
        errorCode,
        errorMessage,
        raw: { errorCode },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async sendText(params: WhatsAppSendTextParams): Promise<WhatsAppSendResult> {
    return this.postMessage(
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: params.to,
        type: "text",
        text: { body: params.body },
      },
      "whatsapp.send.failed"
    );
  }

  async sendDocument(params: WhatsAppSendDocumentParams): Promise<WhatsAppSendResult> {
    if (params.bytes.byteLength > WHATSAPP_DOCUMENT_MAX_BYTES) {
      return {
        messageId: "",
        status: "failed",
        errorCode: "document_too_large",
        errorMessage: "El PDF supera el máximo de 100 MB que acepta WhatsApp para un documento.",
      };
    }
    const uploaded = await this.uploadMedia(params);
    if (!uploaded.ok) return uploaded.result;
    return this.postMessage(
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: params.to,
        type: "document",
        document: { id: uploaded.mediaId, filename: params.filename, caption: params.caption },
      },
      "whatsapp.document.failed"
    );
  }

  private mediaUrl(): string {
    const version = this.graphApiVersion.replace(/^\/*/, "");
    return `https://graph.facebook.com/${version}/${this.phoneNumberId}/media`;
  }

  private async uploadMedia(
    params: WhatsAppSendDocumentParams
  ): Promise<{ ok: true; mediaId: string } | { ok: false; result: WhatsAppSendResult }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const form = new FormData();
      form.set("messaging_product", "whatsapp");
      form.set("type", params.mime);
      form.set("file", new Blob([Buffer.from(params.bytes)], { type: params.mime }), params.filename);
      const res = await fetch(this.mediaUrl(), {
        method: "POST",
        headers: { Authorization: `Bearer ${this.accessToken}` },
        body: form,
        signal: controller.signal,
      });
      const raw = await res.json().catch(() => ({}));
      if (!res.ok) {
        const { errorCode, errorMessage } = sanitizeGraphError(raw, res.status);
        logger.error("whatsapp.media.failed", { httpStatus: res.status, errorCode, phoneNumberId: this.phoneNumberId });
        return { ok: false, result: { messageId: "", status: "failed", errorCode, errorMessage, raw: { httpStatus: res.status, errorCode } } };
      }
      const mediaId = (raw as { id?: string }).id ?? "";
      if (!mediaId) {
        return { ok: false, result: { messageId: "", status: "failed", errorCode: "media_missing", errorMessage: "WhatsApp no devolvió el archivo." } };
      }
      return { ok: true, mediaId };
    } catch (e) {
      const aborted = e instanceof Error && e.name === "AbortError";
      return {
        ok: false,
        result: {
          messageId: "",
          status: "failed",
          errorCode: aborted ? "timeout" : "network_error",
          errorMessage: aborted ? "Timeout al subir el PDF a WhatsApp" : "Error de red al subir el PDF a WhatsApp",
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async sendTemplate(
    params: WhatsAppSendTemplateParams
  ): Promise<WhatsAppSendResult> {
    const languageCode = params.languageCode ?? "es_AR";
    return this.postMessage(
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: params.to,
        type: "template",
        template: {
          name: params.name,
          language: { code: languageCode },
          ...(params.components?.length
            ? { components: params.components }
            : {}),
        },
      },
      "whatsapp.send.failed"
    );
  }

  verifyWebhook(mode: string, token: string, challenge: string): string | null {
    if (mode === "subscribe" && token === this.verifyToken) return challenge;
    return null;
  }

  parseInbound(payload: unknown): WhatsAppInboundMessage[] {
    return parseCloudApiPayload(payload);
  }

  verifySignature(rawBody: string, signature: string | null): boolean {
    return verifyMetaSignature(rawBody, signature, this.appSecret);
  }
}
