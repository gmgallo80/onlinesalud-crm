"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { campaigns } from "@/db/schema";
import { canViewCampaigns } from "@/lib/auth/policies";
import {
  ForbiddenError,
  UnauthorizedError,
  requireCapabilityOrThrow,
} from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";

export async function addCampaignSpend(input: {
  campaignId: string;
  amount: number;
}) {
  try {
    await requireCapabilityOrThrow(canViewCampaigns);

    const orgId = await getDefaultOrganizationId();

    if (!isDbConfigured()) {
      return { ok: false, error: "Base de datos no configurada" };
    }

    if (input.amount <= 0) {
      return { ok: false, error: "El monto debe ser mayor a cero" };
    }

    const campaign = await db.query.campaigns.findFirst({
      where: eq(campaigns.id, input.campaignId),
    });

    if (!campaign || campaign.organizationId !== orgId) {
      return { ok: false, error: "Campaña no encontrada" };
    }

    const currentSpend = Number(campaign.spend) || 0;
    const newSpend = currentSpend + input.amount;

    await db
      .update(campaigns)
      .set({ spend: String(newSpend), updatedAt: new Date() })
      .where(eq(campaigns.id, input.campaignId));

    revalidatePath("/admin/campaigns");
    revalidatePath(`/admin/campaigns/${input.campaignId}`);

    return { ok: true, spend: newSpend };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return { ok: false, error: "No autorizado" };
    }
    if (err instanceof ForbiddenError) {
      return { ok: false, error: "Acceso denegado" };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Error al actualizar spend",
    };
  }
}
