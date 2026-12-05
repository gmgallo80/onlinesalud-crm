"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canManageCatalog, canManageLeads } from "@/lib/auth/policies";
import { requireAuthOrThrow, requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { ContactAccessError, contactViewer } from "@/services/contact-workspace";
import { deleteTag, deleteTagGroup, saveTag, saveTagGroup, setContactTags } from "@/services/contact-tags";

type Result = { ok: true } | { ok: false; error: string };

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

function fail(err: unknown): Result {
  if (err instanceof ContactAccessError) return { ok: false, error: "No tenés acceso a este contacto." };
  return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar" };
}

async function catalogActor() {
  await requireCapabilityOrThrow(canManageCatalog);
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  return getDefaultOrganizationId();
}

function refreshCatalog() {
  revalidatePath("/admin/settings/etiquetas");
  revalidatePath("/admin/contacts", "layout");
}

export async function saveTagGroupAction(fd: FormData): Promise<Result> {
  try {
    const orgId = await catalogActor();
    await saveTagGroup(db, {
      orgId,
      id: text(fd, "id") || null,
      name: text(fd, "name"),
      color: text(fd, "color"),
      isExclusive: fd.get("isExclusive") === "on",
      sortOrder: Number(text(fd, "sortOrder")) || 0,
    });
    refreshCatalog();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveTagAction(fd: FormData): Promise<Result> {
  try {
    const orgId = await catalogActor();
    await saveTag(db, {
      orgId,
      groupId: text(fd, "groupId"),
      id: text(fd, "id") || null,
      name: text(fd, "name"),
      color: text(fd, "color"),
      isActive: fd.get("isActive") === "on",
      sortOrder: Number(text(fd, "sortOrder")) || 0,
    });
    refreshCatalog();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTagAction(id: string): Promise<Result> {
  try {
    await deleteTag(db, await catalogActor(), String(id));
    refreshCatalog();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTagGroupAction(id: string): Promise<Result> {
  try {
    await deleteTagGroup(db, await catalogActor(), String(id));
    refreshCatalog();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setContactTagsAction(contactId: string, tagIds: string[]): Promise<Result> {
  try {
    const session = await requireAuthOrThrow();
    if (!canManageLeads(session.role)) return { ok: false, error: "No tenés permiso para editar etiquetas." };
    if (!isDbConfigured()) return { ok: false, error: "Base de datos no configurada" };
    const viewer = await contactViewer(session);
    await setContactTags(viewer, String(contactId), Array.isArray(tagIds) ? tagIds : []);
    revalidatePath(`/admin/contacts/${contactId}`);
    revalidatePath("/admin/contacts");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
