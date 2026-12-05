import { NextResponse } from "next/server";

import { db, isDbConfigured } from "@/db";
import { parseInboundLead } from "@/features/lead-sources/inbound";
import { logger } from "@/lib/logger";
import { getDefaultOrganizationId } from "@/lib/org";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { ingestLead, listLeadSources, tokenMatches } from "@/services/lead-sources";

/**
 * Inbound leads from external sources (Zapier, Elegimejor, Datex, Meta…).
 * POST /api/webhooks/leads/<fuente> with header "Authorization: Bearer <token>"
 * (or ?token=). JSON body; see docs/LEAD_SOURCES.md for the accepted fields.
 */
export async function POST(request: Request, { params }: { params: Promise<{ source: string }> }) {
  if (!rateLimit(`lead-src:${clientIp(request.headers)}`, 120, 60_000).ok) {
    return NextResponse.json({ error: "Demasiadas solicitudes" }, { status: 429 });
  }
  if (!isDbConfigured()) return NextResponse.json({ error: "Base de datos no configurada" }, { status: 503 });
  const { source: key } = await params;
  const orgId = await getDefaultOrganizationId();
  const source = (await listLeadSources(db, orgId)).find((s) => s.key === key && s.active);
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : new URL(request.url).searchParams.get("token");
  if (!source || !tokenMatches(source.token, token)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  let body: unknown;
  try {
    const type = request.headers.get("content-type") ?? "";
    body = type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")
      ? Object.fromEntries((await request.formData()).entries())
      : await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido" }, { status: 400 });
  }
  let lead;
  try {
    lead = parseInboundLead(body);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Datos inválidos" }, { status: 400 });
  }
  try {
    const result = await ingestLead(db, orgId, source, lead);
    return NextResponse.json({ ok: true, leadId: result.leadId, newContact: result.created });
  } catch (err) {
    logger.error("lead_source.failed", { source: key, error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "No se pudo registrar el prospecto" }, { status: 500 });
  }
}
