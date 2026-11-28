import { NextResponse } from "next/server";

import { canManageIntegrations } from "@/lib/auth/policies";
import {
  ForbiddenError,
  UnauthorizedError,
  requireCapabilityOrThrow,
} from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { runGoogleAdsSync } from "@/services/ads-sync";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await requireCapabilityOrThrow(canManageIntegrations);
    const orgId = await getDefaultOrganizationId();
    const actorUserId = await resolveDbUserId(session);
    const result = await runGoogleAdsSync(orgId, actorUserId);
    return NextResponse.json(result, {
      status: result.status === "NOT_CONFIGURED" ? 200 : result.ok ? 200 : 502,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: "Acceso denegado" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Error al sincronizar Google Ads" },
      { status: 500 }
    );
  }
}
