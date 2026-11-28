import { cookies } from "next/headers";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db, isDbConfigured } from "@/db";
import { env } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getDefaultOrganizationId } from "@/lib/org";
import {
  SESSION_COOKIE,
  SESSION_COOKIE_MAX_AGE,
  TRACKING_COOKIE_MAX_AGE,
  VISITOR_COOKIE,
} from "@/lib/tracking-cookies";
import { ensureVisitorSession, recordEvent } from "@/services/tracking";
import type { TrackingEventType } from "@/types";

const trackingSchema = z.object({
  eventType: z.enum([
    "page_view",
    "cta_click",
    "whatsapp_click",
    "form_start",
    "form_step",
    "form_submit",
  ]),
  landingUrl: z.string().optional(),
  referrer: z.string().optional(),
  utmSource: z.string().optional(),
  utmMedium: z.string().optional(),
  utmCampaign: z.string().optional(),
  utmContent: z.string().optional(),
  utmTerm: z.string().optional(),
  gclid: z.string().optional(),
  fbclid: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  const limited = rateLimit(`tracking:${ip}`, 120, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes" },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const parsed = trackingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  let visitorId = cookieStore.get(VISITOR_COOKIE)?.value;
  let sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (!visitorId) visitorId = nanoid();
  if (!sessionId) sessionId = nanoid();

  const response = NextResponse.json({
    ok: true,
    visitorId,
    sessionId,
    persisted: isDbConfigured(),
  });

  response.cookies.set(VISITOR_COOKIE, visitorId, {
    httpOnly: false,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TRACKING_COOKIE_MAX_AGE,
  });

  response.cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: false,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_COOKIE_MAX_AGE,
  });

  if (!isDbConfigured()) {
    return response;
  }

  try {
    const orgId = await getDefaultOrganizationId();
    const input = {
      visitorId,
      sessionId,
      landingUrl: parsed.data.landingUrl ?? null,
      referrer: parsed.data.referrer ?? null,
      utmSource: parsed.data.utmSource ?? null,
      utmMedium: parsed.data.utmMedium ?? null,
      utmCampaign: parsed.data.utmCampaign ?? null,
      utmContent: parsed.data.utmContent ?? null,
      utmTerm: parsed.data.utmTerm ?? null,
      gclid: parsed.data.gclid ?? null,
      fbclid: parsed.data.fbclid ?? null,
    };

    await ensureVisitorSession(db, orgId, input);
    await recordEvent(db, {
      organizationId: orgId,
      sessionId,
      visitorId,
      eventType: parsed.data.eventType as TrackingEventType,
      payload: parsed.data.payload ?? {},
    });
  } catch {
    // Non-fatal — cookies still set for attribution on lead submit
  }

  return response;
}
