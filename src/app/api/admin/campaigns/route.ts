import { NextResponse } from "next/server";

import { canViewCampaigns } from "@/lib/auth/policies";
import {
  ForbiddenError,
  UnauthorizedError,
  requireCapabilityOrThrow,
} from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import {
  getCampaignPerformanceList,
  resolveDateRange,
  type CampaignPlatformFilter,
} from "@/services/campaign-performance";
import { getAdSyncStates } from "@/services/ads-sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireCapabilityOrThrow(canViewCampaigns);
    const orgId = await getDefaultOrganizationId();
    const url = new URL(request.url);
    const platform = (url.searchParams.get("platform") ??
      "TODAS") as CampaignPlatformFilter;
    const dateRange = resolveDateRange({
      preset: url.searchParams.get("range"),
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
    });

    const [campaigns, syncStates] = await Promise.all([
      getCampaignPerformanceList({ orgId, platform, dateRange }),
      getAdSyncStates(orgId),
    ]);

    return NextResponse.json({
      dateRange,
      platform,
      campaigns,
      syncStates,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: "Acceso denegado" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Error al obtener campañas" },
      { status: 500 }
    );
  }
}
