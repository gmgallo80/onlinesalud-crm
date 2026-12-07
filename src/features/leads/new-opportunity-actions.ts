"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { db, isDbConfigured } from "@/db";
import { familyGroupFromFormData } from "@/features/leads/family-group";
import { NewOpportunityError } from "@/features/leads/new-opportunity-validation";
import { canAssignLead } from "@/lib/auth/policies";
import { requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { createManualOpportunity } from "@/services/manual-opportunity";
import { getDefaultOrganizationId } from "@/lib/org";

export type NewOpportunityState = { error?: string; leadId?: string };

export async function saveNewOpportunity(_prev: NewOpportunityState, form: FormData): Promise<NewOpportunityState> {
  const actor = await requireCapabilityOrThrow(canAssignLead);
  if (!isDbConfigured()) return { error: "La base de datos no está configurada." };
  try {
    const raw = Object.fromEntries(
      [...form.entries()].filter(([k, v]) => typeof v === "string" && !k.startsWith("family_"))
    );
    const leadId = await createManualOpportunity(db, actor, raw, familyGroupFromFormData(form));
    const { runAutomations } = await import("@/services/automation");
    const orgId = await getDefaultOrganizationId();
    await runAutomations(db, orgId, { type: "LEAD_CREATED", leadId, source: typeof raw.source === "string" ? raw.source : null });
    for (const path of ["/admin", "/admin/leads", "/admin/pipeline"]) revalidatePath(path);
    return { leadId };
  } catch (err) {
    return {
      error:
        err instanceof z.ZodError
          ? err.issues[0]?.message ?? "Revisá los datos."
          : err instanceof NewOpportunityError
            ? err.message
            : "No pudimos guardar. Podés reintentar sin duplicar la oportunidad.",
    };
  }
}
