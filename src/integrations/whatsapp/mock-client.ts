import { nanoid } from "nanoid";

import { logger } from "@/lib/logger";
import { parseCloudApiPayload } from "./parse-cloud-payload";
import type {
  WhatsAppClient,
  WhatsAppInboundMessage,
  WhatsAppSendDocumentParams,
  WhatsAppSendResult,
  WhatsAppSendTemplateParams,
  WhatsAppSendTextParams,
} from "./types";

export class MockWhatsAppClient implements WhatsAppClient {
  readonly mode = "mock" as const;
  private verifyToken: string;
  /** Optional: simulate provider failures in tests */
  failNextSend = false;
  /** Documents handed to the mock provider. Not a Cloud API acceptance. */
  documents: WhatsAppSendDocumentParams[] = [];

  constructor(verifyToken: string) {
    this.verifyToken = verifyToken;
  }

  async sendText(params: WhatsAppSendTextParams): Promise<WhatsAppSendResult> {
    if (this.failNextSend) {
      this.failNextSend = false;
      logger.error("whatsapp.send.failed", { mode: "mock", errorCode: "mock_fail" });
      return {
        messageId: "",
        status: "failed",
        errorCode: "mock_fail",
        errorMessage: "Mock send failure",
      };
    }
    const messageId = `mock_${nanoid(12)}`;
    logger.info("whatsapp.send.success", {
      mode: "mock",
      providerMessageId: messageId,
      bodyPreview: params.body.slice(0, 80),
    });
    return { messageId, status: "mocked" };
  }

  async sendDocument(params: WhatsAppSendDocumentParams): Promise<WhatsAppSendResult> {
    if (this.failNextSend) {
      this.failNextSend = false;
      return {
        messageId: "",
        status: "failed",
        errorCode: "mock_fail",
        errorMessage: "Mock document send failure",
      };
    }
    this.documents.push(params);
    const messageId = `mock_doc_${nanoid(12)}`;
    logger.info("whatsapp.send.success", {
      mode: "mock",
      providerMessageId: messageId,
      filename: params.filename,
      bytes: params.bytes.byteLength,
    });
    return { messageId, status: "mocked" };
  }

  async sendTemplate(
    params: WhatsAppSendTemplateParams
  ): Promise<WhatsAppSendResult> {
    if (this.failNextSend) {
      this.failNextSend = false;
      return {
        messageId: "",
        status: "failed",
        errorCode: "mock_fail",
        errorMessage: "Mock template send failure",
      };
    }
    const messageId = `mock_tpl_${nanoid(12)}`;
    logger.info("whatsapp.send.success", {
      mode: "mock",
      template: params.name,
      providerMessageId: messageId,
    });
    return { messageId, status: "mocked" };
  }

  verifyWebhook(mode: string, token: string, challenge: string): string | null {
    if (mode === "subscribe" && token === this.verifyToken) return challenge;
    return null;
  }

  parseInbound(payload: unknown): WhatsAppInboundMessage[] {
    return parseCloudApiPayload(payload);
  }

  verifySignature(): boolean {
    // Mock accepts any signature — webhook route skips HMAC when mode=mock
    // unless a signature header is present (tests may inject).
    return true;
  }
}
