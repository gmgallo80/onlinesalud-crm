import { withBase } from "@/lib/base-path";
import type { NextRequest } from "next/server";

import { db, isDbConfigured } from "@/db";
import { UnauthorizedError, requireAuthOrThrow } from "@/lib/auth/require-auth";
import { logger } from "@/lib/logger";
import { ContactAccessError, contactViewer } from "@/services/contact-workspace";
import { googleDepsFromEnv } from "@/services/google-access";
import { completeGoogleAuth } from "@/services/google-calendar-connection";

export const dynamic = "force-dynamic";

/**
 * OAuth redirect URI. Requires the CRM session of the user who started the
 * flow; the code is exchanged server-side and never reaches the client.
 */
export async function GET(request: NextRequest) {
  const done = (result: string) => {
    // Relative Location (public origin behind the proxy). The authorization
    // code is in this request URL: never leak it through Referer or caches.
    return new Response(null, {
      status: 303,
      headers: { Location: withBase(`/admin/agenda/google?resultado=${result}`), "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" },
    });
  };
  try {
    const actor = await contactViewer(await requireAuthOrThrow());
    const deps = googleDepsFromEnv();
    if (!deps || !isDbConfigured()) return done("NOT_CONFIGURED");
    const q = request.nextUrl.searchParams;
    const result = await completeGoogleAuth(db, actor, { state: q.get("state"), code: q.get("code"), error: q.get("error") }, deps);
    logger.info("calendar.oauth_callback", { result });
    return done(result);
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ContactAccessError) {
      return new Response(null, { status: 303, headers: { Location: withBase("/login"), "Cache-Control": "no-store" } });
    }
    logger.error("calendar.oauth_callback_failed", { error: err instanceof Error ? err.name : "unknown" });
    return done("GOOGLE_ERROR");
  }
}
