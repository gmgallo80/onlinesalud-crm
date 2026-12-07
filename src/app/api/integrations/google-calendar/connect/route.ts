import { withBase } from "@/lib/base-path";
import { NextResponse, type NextRequest } from "next/server";

import { db, isDbConfigured } from "@/db";
import { UnauthorizedError, requireAuthOrThrow } from "@/lib/auth/require-auth";
import { logger } from "@/lib/logger";
import { ContactAccessError, contactViewer } from "@/services/contact-workspace";
import { googleDepsFromEnv } from "@/services/google-access";
import { CalendarConnectionError, startGoogleAuth } from "@/services/google-calendar-connection";

export const dynamic = "force-dynamic";

// Relative Location: resolved by the browser against the public origin (Plesk proxy).
const local = (path: string) => new Response(null, { status: 303, headers: { Location: withBase(path), "Cache-Control": "no-store" } });
const back = (result: string) => local(`/admin/agenda/google?resultado=${result}`);

/**
 * Starts the Google Calendar OAuth flow for the signed-in CRM user. POST from
 * a same-origin form only: link prefetching or another site cannot start it.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && !URL.canParse(origin)) return new Response(null, { status: 403 });
  if (origin && (!host || new URL(origin).host !== host)) return new Response(null, { status: 403 });
  try {
    const actor = await contactViewer(await requireAuthOrThrow());
    const deps = googleDepsFromEnv();
    if (!deps || !isDbConfigured()) return back("NOT_CONFIGURED");
    const form = await request.formData();
    const purpose = form.get("proposito") === "disponibilidad" ? "FREEBUSY" : "CONNECT";
    const url = await startGoogleAuth(db, actor, purpose, deps);
    return NextResponse.redirect(url, 303);
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ContactAccessError) {
      return local("/login");
    }
    if (err instanceof CalendarConnectionError) return back(err.code);
    logger.error("calendar.oauth_start_failed", { error: err instanceof Error ? err.name : "unknown" });
    return back("GOOGLE_ERROR");
  }
}
