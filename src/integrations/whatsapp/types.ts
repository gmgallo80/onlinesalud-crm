export type WhatsAppSendTextParams = {
  to: string;
  body: string;
};

export type WhatsAppSendDocumentParams = {
  to: string;
  filename: string;
  caption: string;
  bytes: Uint8Array;
  mime: "application/pdf";
};

export type WhatsAppSendTemplateParams = {
  to: string;
  name: string;
  languageCode?: string;
  /** Meta template components (body/header/buttons). Opaque passthrough. */
  components?: unknown[];
};

export type WhatsAppSendResult = {
  messageId: string;
  status: "sent" | "mocked" | "failed";
  raw?: unknown;
  errorCode?: string;
  errorMessage?: string;
};

export type WhatsAppInboundMediaType =
  | "text"
  | "image"
  | "document"
  | "audio"
  | "video"
  | "sticker"
  | "location"
  | "contacts"
  | "interactive"
  | "button"
  | "reaction"
  | "unsupported"
  | "unknown";

export type WhatsAppInboundMessage = {
  waMessageId: string;
  from: string;
  timestamp: string;
  type: WhatsAppInboundMediaType;
  text?: string;
  mediaId?: string;
  /** Profile name from Meta contacts[] when present */
  profileName?: string;
  phoneNumberId?: string;
  status?: "delivered" | "read" | "sent" | "failed";
  statusErrors?: Array<{ code?: number; title?: string; message?: string }>;
};

export interface WhatsAppClient {
  readonly mode: "mock" | "live";
  sendText(params: WhatsAppSendTextParams): Promise<WhatsAppSendResult>;
  sendTemplate(params: WhatsAppSendTemplateParams): Promise<WhatsAppSendResult>;
  /**
   * Optional until a client can upload a document. Callers must treat a missing
   * method as "cannot send", never as a successful delivery.
   */
  sendDocument?(params: WhatsAppSendDocumentParams): Promise<WhatsAppSendResult>;
  verifyWebhook(mode: string, token: string, challenge: string): string | null;
  parseInbound(payload: unknown): WhatsAppInboundMessage[];
  verifySignature?(rawBody: string, signature: string | null): boolean;
}
