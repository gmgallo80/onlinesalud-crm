/**
 * Outbound email. EMAIL_MODE=mock (default) never sends: the CRM records the
 * email as MOCK so the flow can be tested before SMTP is configured.
 * EMAIL_MODE=smtp sends through any SMTP server (Plesk mail, Gmail/Workspace,
 * Brevo, SES…) with nodemailer.
 */

import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

export type OutboundEmail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string | null;
};

export type EmailSendResult =
  | { status: "sent"; messageId: string | null }
  | { status: "mock" }
  | { status: "failed"; error: string };

export interface EmailClient {
  readonly mode: "mock" | "smtp";
  send(email: OutboundEmail): Promise<EmailSendResult>;
}

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
};

export class MockEmailClient implements EmailClient {
  readonly mode = "mock" as const;
  readonly sent: OutboundEmail[] = [];
  async send(email: OutboundEmail): Promise<EmailSendResult> {
    this.sent.push(email);
    return { status: "mock" };
  }
}

/**
 * EMAIL_MODE=smtp with missing settings: every send fails visibly (logged as
 * "no enviado" in the lead) instead of pretending it went out.
 */
export class MisconfiguredEmailClient implements EmailClient {
  readonly mode = "smtp" as const;
  constructor(private readonly missing: string[]) {}
  async send(): Promise<EmailSendResult> {
    return { status: "failed", error: `SMTP incompleto: falta ${this.missing.join(", ")}` };
  }
}

type NodemailerTransport = {
  sendMail(input: Record<string, unknown>): Promise<{ messageId?: string }>;
};

export class SmtpEmailClient implements EmailClient {
  readonly mode = "smtp" as const;
  private transport: Promise<NodemailerTransport> | null = null;

  constructor(private readonly config: SmtpConfig) {}

  private getTransport(): Promise<NodemailerTransport> {
    if (!this.transport) {
      this.transport = import("nodemailer").then((mod) => {
        const nodemailer = (mod as { default?: unknown }).default ?? mod;
        return (nodemailer as { createTransport(o: Record<string, unknown>): NodemailerTransport }).createTransport({
          host: this.config.host,
          port: this.config.port,
          secure: this.config.secure,
          auth: this.config.user ? { user: this.config.user, pass: this.config.password ?? "" } : undefined,
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 30_000,
        });
      });
    }
    return this.transport;
  }

  async send(email: OutboundEmail): Promise<EmailSendResult> {
    try {
      const transport = await this.getTransport();
      const info = await transport.sendMail({
        from: this.config.from,
        to: email.to,
        subject: email.subject,
        text: email.text,
        html: email.html,
        replyTo: email.replyTo || undefined,
      });
      return { status: "sent", messageId: info.messageId ?? null };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error SMTP";
      logger.error("email.smtp_failed", { error: message.slice(0, 200) });
      return { status: "failed", error: sanitizeSmtpError(message) };
    }
  }
}

/** Never leak credentials or full server dialogs to the UI. */
export function sanitizeSmtpError(message: string): string {
  const m = message.toLowerCase();
  if (/auth|535|534|credentials|login/.test(m)) return "El servidor SMTP rechazó el usuario o la contraseña.";
  if (/timeout|timed out|etimedout/.test(m)) return "El servidor SMTP no respondió a tiempo.";
  if (/enotfound|econnrefused|getaddrinfo|connect/.test(m)) return "No se pudo conectar al servidor SMTP.";
  if (/recipient|550|553|mailbox/.test(m)) return "El servidor rechazó la dirección del destinatario.";
  if (/cannot find module|nodemailer/.test(m)) return "Falta instalar nodemailer en el servidor (npm install).";
  return "No se pudo enviar el email.";
}

export type EmailIntegrationStatus =
  | { status: "MOCK" }
  | { status: "SMTP"; host: string; from: string }
  | { status: "MISCONFIGURED"; missing: string[] };

export function resolveEmailStatus(e: Partial<typeof env> = env): EmailIntegrationStatus {
  if (e.EMAIL_MODE !== "smtp") return { status: "MOCK" };
  const missing = [
    !e.SMTP_HOST ? "SMTP_HOST" : null,
    !e.EMAIL_FROM ? "EMAIL_FROM" : null,
    e.SMTP_USER && !e.SMTP_PASSWORD ? "SMTP_PASSWORD" : null,
  ].filter((x): x is string => Boolean(x));
  if (missing.length) return { status: "MISCONFIGURED", missing };
  return { status: "SMTP", host: e.SMTP_HOST!, from: e.EMAIL_FROM! };
}

let cached: EmailClient | null = null;

/** SMTP client when EMAIL_MODE=smtp is complete; failing client when smtp is incomplete; mock otherwise. */
export function getEmailClient(): EmailClient {
  if (cached) return cached;
  const status = resolveEmailStatus();
  if (status.status === "SMTP") {
    cached = new SmtpEmailClient({
      host: env.SMTP_HOST!,
      port: env.SMTP_PORT,
      secure: Boolean(env.SMTP_SECURE),
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from: env.EMAIL_FROM!,
    });
  } else if (status.status === "MISCONFIGURED") {
    logger.warn("email.misconfigured", { missing: status.missing });
    cached = new MisconfiguredEmailClient(status.missing);
  } else {
    cached = new MockEmailClient();
  }
  return cached;
}

/** Tests only. */
export function setEmailClientForTests(client: EmailClient | null) {
  cached = client;
}
