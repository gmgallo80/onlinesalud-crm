"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { leads } from "@/db/schema";
import { canManageCatalog, canViewLead } from "@/lib/auth/policies";
import { requireAuthOrThrow, requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { applyInactivityRules, archiveLead, reactivateLead, saveInactivityRules } from "@/services/inactivity";

type Result = { ok: true } | { ok: false; error: string };

async function accessibleLead(leadId: string) {
  const session = await requireAuthOrThrow();
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, String(leadId)), eq(leads.organizationId, orgId)) });
  if (!lead || !canViewLead(session, lead, dbUserId)) throw new Error("No tenés acceso a esta oportunidad");
  return { orgId, dbUserId, lead };
}

function fail(err: unknown): Result {
  return { ok: false, error: err instanceof Error ? err.message : "No se pudo completar" };
}

function refresh(leadId: string) {
  revalidatePath("/admin/cementerio");
  revalidatePath("/admin/pipeline");
  revalidatePath("/admin/leads");
  revalidatePath(`/admin/leads/${leadId}`);
}

export async function reactivateLeadAction(leadId: string): Promise<Result> {
  try {
    const { orgId, dbUserId, lead } = await accessibleLead(leadId);
    await reactivateLead(db, { orgId, leadId: lead.id, actorUserId: dbUserId });
    refresh(lead.id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function archiveLeadAction(leadId: string): Promise<Result> {
  try {
    const { orgId, dbUserId, lead } = await accessibleLead(leadId);
    await archiveLead(db, { orgId, leadId: lead.id, actorUserId: dbUserId });
    refresh(lead.id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveInactivityRulesAction(fd: FormData): Promise<Result> {
  try {
    await requireCapabilityOrThrow(canManageCatalog);
    const orgId = await getDefaultOrganizationId();
    const n = (k: string) => Number(fd.get(k));
    await saveInactivityRules(db, orgId, {
      enabled: fd.get("enabled") === "on",
      contactedDays: n("contactedDays"),
      quotedDays: n("quotedDays"),
      noResponseArchiveDays: n("noResponseArchiveDays"),
      lostArchiveDays: n("lostArchiveDays"),
    });
    await applyInactivityRules(db, orgId, { force: true });
    revalidatePath("/admin/settings/inactividad");
    revalidatePath("/admin/pipeline");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
