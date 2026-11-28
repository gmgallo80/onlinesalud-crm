"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { saveEmailTemplate } from "@/services/email";
import { savePlan, saveProvider } from "@/services/health-providers";
import { saveStageLabels } from "@/services/stage-labels";
import { getDefaultOrganizationId } from "@/lib/org";
import { PIPELINE_STAGES, type LeadStage } from "@/types";

type Result = { ok: true } | { ok: false; error: string };

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

function fail(err: unknown): Result {
  return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar" };
}

async function actor() {
  const session = await requireCapabilityOrThrow(canManageCatalog);
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  return { session, orgId: await getDefaultOrganizationId(), dbUserId: await resolveDbUserId(session) };
}

export async function saveProviderAction(fd: FormData): Promise<Result> {
  try {
    const { orgId } = await actor();
    await saveProvider(db, {
      orgId,
      id: text(fd, "id") || null,
      name: text(fd, "name"),
      website: text(fd, "website"),
      notes: text(fd, "notes"),
      isActive: fd.get("isActive") === "on",
      sortOrder: Number(text(fd, "sortOrder")) || 0,
    });
    revalidatePath("/admin/settings/prepagas");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function savePlanAction(fd: FormData): Promise<Result> {
  try {
    const { orgId } = await actor();
    await savePlan(db, {
      orgId,
      providerId: text(fd, "providerId"),
      id: text(fd, "id") || null,
      name: text(fd, "name"),
      code: text(fd, "code"),
      isActive: fd.get("isActive") === "on",
      sortOrder: Number(text(fd, "sortOrder")) || 0,
    });
    revalidatePath("/admin/settings/prepagas");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveEmailTemplateAction(fd: FormData): Promise<Result> {
  try {
    const { orgId, dbUserId } = await actor();
    await saveEmailTemplate(db, {
      orgId,
      actorUserId: dbUserId,
      id: text(fd, "id") || null,
      name: text(fd, "name"),
      subject: text(fd, "subject"),
      body: text(fd, "body"),
      isActive: fd.get("isActive") === "on",
    });
    revalidatePath("/admin/settings/emails");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveStageLabelsAction(fd: FormData): Promise<Result> {
  try {
    const { orgId } = await actor();
    const labels: Partial<Record<LeadStage, string>> = {};
    for (const stage of PIPELINE_STAGES) labels[stage] = text(fd, stage);
    await saveStageLabels(db, orgId, labels);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
