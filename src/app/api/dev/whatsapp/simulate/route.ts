import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "@/db";
import { organizations } from "@/db/schema";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { processWhatsAppInbound } from "@/services/whatsapp-inbound";
import type { WhatsAppInboundMessage } from "@/integrations/whatsapp/types";

/**
 * DEV-only: simulate an inbound WhatsApp message without Meta.
 * Blocked in production. Does not claim the payload came from Meta.
 */
export async function POST(request: NextRequest) {
  if (env.NODE_ENV === "production") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const ip = clientIp(request.headers);
  const rl = rateLimit(`wa-sim:${ip}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  if (!isDbConfigured()) {
    return NextResponse.json({ error: "db_not_configured" }, { status: 503 });
  }

  let body: {
    from?: string;
    text?: string;
    waMessageId?: string;
    status?: WhatsAppInboundMessage["status"];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const from = body.from?.trim();
  if (!from) {
    return NextResponse.json(
      { error: "from_required", hint: "E.164 digits e.g. 5491112345678" },
      { status: 400 }
    );
  }

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, env.NEXT_PUBLIC_ORG_SLUG))
    .limit(1);

  if (!org) {
    return NextResponse.json({ error: "no_org" }, { status: 404 });
  }

  const inbound: WhatsAppInboundMessage[] = [
    {
      waMessageId: body.waMessageId || `dev_${nanoid(16)}`,
      from,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: "text",
      text: body.text ?? "Hola, quiero cotizar una prepaga",
      status: body.status,
    },
  ];

  logger.info("whatsapp.dev_simulate", {
    from,
    waMessageId: inbound[0].waMessageId,
  });

  const result = await processWhatsAppInbound(db, org.id, inbound);
  return NextResponse.json({
    ok: true,
    mode: "dev_simulate",
    ...result,
    waMessageId: inbound[0].waMessageId,
  });
}
