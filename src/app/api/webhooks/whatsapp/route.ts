import { NextRequest, NextResponse } from "next/server";

import { db, isDbConfigured } from "@/db";
import {
  extractWhatsAppPhoneNumberId,
  getWhatsAppClient,
  resolveWhatsAppAppSecret,
} from "@/integrations/whatsapp";
import { verifyMetaSignature } from "@/integrations/whatsapp/parse-cloud-payload";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import {
  processWhatsAppInbound,
  resolveWhatsAppIntegrationStatus,
} from "@/services/whatsapp-inbound";
import { resolveOrganizationForWhatsApp } from "@/services/whatsapp-org";

export async function GET(request: NextRequest) {
  const client = getWhatsAppClient();
  const mode = request.nextUrl.searchParams.get("hub.mode") ?? "";
  const token = request.nextUrl.searchParams.get("hub.verify_token") ?? "";
  const challenge = request.nextUrl.searchParams.get("hub.challenge") ?? "";

  const result = client.verifyWebhook(mode, token, challenge);
  if (result == null) {
    logger.warn("whatsapp.webhook.verify_failed", { mode });
    return new NextResponse("Forbidden", { status: 403 });
  }
  logger.info("whatsapp.webhook.verified");
  return new NextResponse(result, {
    status: 200,
    headers: { "Content-Type": "text/plain" },
  });
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  const rl = rateLimit(`wa:${ip}`, 200, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  // Raw body BEFORE JSON.parse — required for X-Hub-Signature-256.
  const rawBody = await request.text();
  const client = getWhatsAppClient();
  const signature = request.headers.get("x-hub-signature-256");
  const appSecret = resolveWhatsAppAppSecret();

  // Live mode must verify signatures; refuse live without secret.
  if (client.mode === "live") {
    const status = resolveWhatsAppIntegrationStatus({
      mode: "live",
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: env.WHATSAPP_ACCESS_TOKEN,
      appSecret,
    });
    if (status.status === "ERROR" || status.status === "NOT_CONFIGURED") {
      logger.warn("whatsapp.live_misconfigured", { detail: status.detail });
      return NextResponse.json({ error: "misconfigured" }, { status: 503 });
    }
    if (!client.verifySignature?.(rawBody, signature)) {
      logger.warn("whatsapp.webhook.signature_invalid", {
        hasSignature: Boolean(signature),
      });
      return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
    }
  } else if (signature && appSecret) {
    // Optional HMAC check in mock when secret + header are both present (test harness).
    if (!verifyMetaSignature(rawBody, signature, appSecret)) {
      logger.warn("whatsapp.webhook.signature_invalid", {
        hasSignature: Boolean(signature),
      });
      return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
    }
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    logger.warn("whatsapp.webhook.ignored", { reason: "invalid_json" });
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const inbound = client.parseInbound(payload);
  const phoneNumberId = extractWhatsAppPhoneNumberId(payload);
  const messageCount = inbound.filter((m) => !m.status).length;
  const statusCount = inbound.filter((m) => Boolean(m.status)).length;

  logger.info("whatsapp.webhook.received", {
    phoneNumberId: phoneNumberId ?? undefined,
    messageCount,
    statusCount,
    count: inbound.length,
    clientMode: client.mode,
    whatsappMode: env.WHATSAPP_MODE,
  });

  if (!isDbConfigured()) {
    logger.warn("whatsapp.webhook.ignored", {
      reason: "db_not_configured",
      messageCount,
    });
    return NextResponse.json({
      ok: true,
      mode: "dry-run",
      count: inbound.length,
    });
  }

  const orgResolution = await resolveOrganizationForWhatsApp(db, phoneNumberId);
  if (!orgResolution.ok) {
    logger.warn("whatsapp.webhook.ignored", {
      reason: orgResolution.reason,
      phoneNumberId: phoneNumberId ?? undefined,
    });
    // ACK to Meta so it does not retry forever for unknown numbers;
    // do not attach to a wrong organization.
    return NextResponse.json({
      ok: true,
      skipped: orgResolution.reason,
    });
  }

  logger.info("whatsapp.webhook.organization_resolved", {
    organizationId: orgResolution.organizationId,
    source: orgResolution.source,
    phoneNumberId: phoneNumberId ?? undefined,
  });

  // Always await persistence before ACK.
  // Deferred `after()` returned 200 while work could be dropped under
  // Plesk/Passenger + custom app.js — Meta saw success, CRM stored nothing.
  try {
    const result = await processWhatsAppInbound(
      db,
      orgResolution.organizationId,
      inbound
    );
    logger.info("whatsapp.webhook.processed", {
      ...result,
      organizationId: orgResolution.organizationId,
      source: orgResolution.source,
      phoneNumberId: phoneNumberId ?? undefined,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    logger.error("whatsapp.webhook.error", {
      stage: "process_inbound",
      errorType: e instanceof Error ? e.name : "unknown",
      error: e instanceof Error ? e.message : String(e),
      organizationId: orgResolution.organizationId,
      phoneNumberId: phoneNumberId ?? undefined,
      messageCount,
    });
    // 500 so Meta retries; processWhatsAppInbound is idempotent on wa_message_id.
    return NextResponse.json({ error: "process_failed" }, { status: 500 });
  }
}
