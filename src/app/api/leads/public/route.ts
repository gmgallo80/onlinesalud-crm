import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db, isDbConfigured } from "@/db";
import { logger } from "@/lib/logger";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getDefaultOrganizationId } from "@/lib/org";
import { SESSION_COOKIE, VISITOR_COOKIE } from "@/lib/tracking-cookies";
import { INCOME_TYPES } from "@/db/enums";
import { familyFromAges } from "@/features/leads/family-group";
import { createLeadFromForm } from "@/services/leads";
import { recordEvent } from "@/services/tracking";

const leadSchema = z.object({
  firstName: z.string().min(1, "Nombre requerido"),
  lastName: z.string().min(1, "Apellido requerido"),
  phone: z.string().min(8, "Teléfono inválido"),
  email: z.string().email("Email inválido").optional().or(z.literal("")),
  /** Ages of the group, titular first. Ej.: [42, 40, 8]. */
  ages: z.array(z.coerce.number().int().min(0).max(110)).max(12).optional(),
  incomeType: z.enum(INCOME_TYPES).optional().nullable(),
  grossSalary: z.coerce.number().nonnegative().optional().nullable(),
  currentCoverage: z.string().max(120).optional().nullable(),
  zone: z.string().max(120).optional().nullable(),
  /** Slug of the prepaga of interest (ej.: "swiss-medical"). */
  provider: z.string().max(80).optional().nullable(),
  timeline: z.enum(["ASAP", "1_3_MONTHS", "3_6_MONTHS", "EVALUATING"]).optional().nullable(),
  comments: z.string().max(2000).optional().nullable(),
  consent: z.literal(true, { message: "Debe aceptar el consentimiento" }),
  utmSource: z.string().optional(),
  utmMedium: z.string().optional(),
  utmCampaign: z.string().optional(),
  utmContent: z.string().optional(),
  utmTerm: z.string().optional(),
  gclid: z.string().optional(),
  fbclid: z.string().optional(),
  landingUrl: z.string().optional(),
  referrer: z.string().optional(),
});

export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  const limited = rateLimit(`leads:${ip}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes. Intentá más tarde." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const parsed = leadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!isDbConfigured()) {
    return NextResponse.json({
      ok: true,
      demo: true,
      message:
        "Recibimos tu solicitud. Te contactaremos a la brevedad (modo demo sin base de datos).",
    });
  }

  try {
    const cookieStore = await cookies();
    const visitorId = cookieStore.get(VISITOR_COOKIE)?.value;
    const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
    const orgId = await getDefaultOrganizationId();
    const data = parsed.data;

    const result = await createLeadFromForm(db, orgId, {
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone,
      email: data.email || null,
      familyGroup: data.ages?.length ? familyFromAges(data.ages) : null,
      incomeType: data.incomeType ?? null,
      grossSalary: data.grossSalary ?? null,
      currentCoverage: data.currentCoverage ?? null,
      zone: data.zone ?? null,
      interestedProvider: data.provider ?? null,
      timeline: data.timeline ?? null,
      observations: data.comments,
      source: "landing_form",
      consentAt: new Date(),
      consentVersion: "2026-11",
      session:
        visitorId && sessionId
          ? {
              visitorId,
              sessionId,
              landingUrl: data.landingUrl,
              referrer: data.referrer,
              utmSource: data.utmSource,
              utmMedium: data.utmMedium,
              utmCampaign: data.utmCampaign,
              utmContent: data.utmContent,
              utmTerm: data.utmTerm,
              gclid: data.gclid,
              fbclid: data.fbclid,
            }
          : null,
      utmCampaign: data.utmCampaign,
    });

    if (visitorId && sessionId) {
      await recordEvent(db, {
        organizationId: orgId,
        sessionId,
        visitorId,
        eventType: "form_submit",
        leadId: result.leadId,
      });
    }

    return NextResponse.json({
      ok: true,
      leadId: result.leadId,
      message: "¡Gracias! Un asesor de Opciones de Salud te va a contactar con tu cotización.",
    });
  } catch (err) {
    logger.error("public_lead.failed", { error: err instanceof Error ? err.name : "unknown" });
    return NextResponse.json({ error: "No pudimos registrar la solicitud. Probá de nuevo." }, { status: 500 });
  }
}
