"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { deleteLeadSource, upsertLeadSource } from "@/services/lead-sources";

type Result = { ok: true } | { ok: false; error: string };

function text(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

async function orgOrThrow() {
  await requireCapabilityOrThrow(canManageCatalog);
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  return getDefaultOrganizationId();
}

export async function saveLeadSourceAction(fd: FormData): Promise<Result> {
  try {
    const orgId = await orgOrThrow();
    await upsertLeadSource(db, orgId, {
      key: text(fd, "key"),
      name: text(fd, "name") ?? "",
      sellerId: text(fd, "sellerId"),
      active: fd.get("active") === "on",
      rotate: fd.get("rotate") === "on",
    });
    revalidatePath("/admin/settings/fuentes");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar" };
  }
}

export async function deleteLeadSourceAction(key: string): Promise<Result> {
  try {
    const orgId = await orgOrThrow();
    await deleteLeadSource(db, orgId, String(key));
    revalidatePath("/admin/settings/fuentes");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "No se pudo borrar" };
  }
}
