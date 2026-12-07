import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { db as defaultDb, type DbClient } from "@/db";
import { contactTagAssignments, contactTagGroups, contactTags } from "@/db/contact-tags";
import { activities } from "@/db/schema";
import { normalizeTagColor, type TagColor } from "@/features/contact-tags/colors";
import { validateTagSelection } from "@/features/contact-tags/selection";

export { MAX_TAGS_PER_CONTACT, validateTagSelection } from "@/features/contact-tags/selection";
import { ContactAccessError, getContact, UUID, type ContactViewer } from "@/services/contact-workspace";


export type TagCatalogGroup = {
  id: string;
  name: string;
  color: TagColor;
  isExclusive: boolean;
  sortOrder: number;
  tags: { id: string; name: string; color: TagColor; ownColor: TagColor | null; isActive: boolean; sortOrder: number; usage: number }[];
};

export type ContactTag = { id: string; name: string; color: TagColor; groupId: string; groupName: string };

// ─── Catalog ────────────────────────────────────────────────────────────────

export async function listTagCatalog(db: DbClient, orgId: string, opts: { withUsage?: boolean } = {}): Promise<TagCatalogGroup[]> {
  const groups = await db.select().from(contactTagGroups).where(eq(contactTagGroups.organizationId, orgId))
    .orderBy(asc(contactTagGroups.sortOrder), asc(contactTagGroups.name));
  const tags = await db.select().from(contactTags).where(eq(contactTags.organizationId, orgId))
    .orderBy(asc(contactTags.sortOrder), asc(contactTags.name));
  const usage = new Map<string, number>();
  if (opts.withUsage && tags.length) {
    const rows = await db.select({ tagId: contactTagAssignments.tagId, n: sql<number>`count(*)::int` })
      .from(contactTagAssignments).where(eq(contactTagAssignments.organizationId, orgId)).groupBy(contactTagAssignments.tagId);
    for (const r of rows) usage.set(r.tagId, r.n);
  }
  return groups.map((g) => {
    const groupColor = normalizeTagColor(g.color) ?? "slate";
    return {
      id: g.id,
      name: g.name,
      color: groupColor,
      isExclusive: g.isExclusive,
      sortOrder: g.sortOrder,
      tags: tags.filter((t) => t.groupId === g.id).map((t) => ({
        id: t.id,
        name: t.name,
        ownColor: normalizeTagColor(t.color),
        color: normalizeTagColor(t.color) ?? groupColor,
        isActive: t.isActive,
        sortOrder: t.sortOrder,
        usage: usage.get(t.id) ?? 0,
      })),
    };
  });
}

function cleanName(value: string, what: string): string {
  const name = value.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) throw new Error(`El nombre ${what} es obligatorio.`);
  return name;
}

function uniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "23505";
}

export async function saveTagGroup(
  db: DbClient,
  input: { orgId: string; id?: string | null; name: string; color?: string | null; isExclusive: boolean; sortOrder?: number }
) {
  const values = {
    name: cleanName(input.name, "del grupo"),
    color: normalizeTagColor(input.color) ?? "slate",
    isExclusive: input.isExclusive,
    sortOrder: input.sortOrder ?? 0,
    updatedAt: new Date(),
  };
  try {
    if (input.id) {
      if (!UUID.test(input.id)) throw new Error("Grupo no encontrado.");
      const [row] = await db.update(contactTagGroups).set(values)
        .where(and(eq(contactTagGroups.id, input.id), eq(contactTagGroups.organizationId, input.orgId))).returning();
      if (!row) throw new Error("Grupo no encontrado.");
      return row;
    }
    const [row] = await db.insert(contactTagGroups).values({ organizationId: input.orgId, ...values }).returning();
    return row;
  } catch (err) {
    if (uniqueViolation(err)) throw new Error("Ya existe un grupo con ese nombre.");
    throw err;
  }
}

export async function saveTag(
  db: DbClient,
  input: { orgId: string; groupId: string; id?: string | null; name: string; color?: string | null; isActive: boolean; sortOrder?: number }
) {
  if (!UUID.test(input.groupId)) throw new Error("Grupo no encontrado.");
  const [group] = await db.select({ id: contactTagGroups.id }).from(contactTagGroups)
    .where(and(eq(contactTagGroups.id, input.groupId), eq(contactTagGroups.organizationId, input.orgId))).limit(1);
  if (!group) throw new Error("Grupo no encontrado.");
  const values = {
    name: cleanName(input.name, "de la etiqueta"),
    color: normalizeTagColor(input.color),
    isActive: input.isActive,
    sortOrder: input.sortOrder ?? 0,
    updatedAt: new Date(),
  };
  try {
    if (input.id) {
      if (!UUID.test(input.id)) throw new Error("Etiqueta no encontrada.");
      const [row] = await db.update(contactTags).set(values)
        .where(and(eq(contactTags.id, input.id), eq(contactTags.organizationId, input.orgId), eq(contactTags.groupId, group.id))).returning();
      if (!row) throw new Error("Etiqueta no encontrada.");
      return row;
    }
    const [row] = await db.insert(contactTags).values({ organizationId: input.orgId, groupId: group.id, ...values }).returning();
    return row;
  } catch (err) {
    if (uniqueViolation(err)) throw new Error("Ya existe una etiqueta con ese nombre en el grupo.");
    throw err;
  }
}

/** Deletes a tag and removes it from every contact. */
export async function deleteTag(db: DbClient, orgId: string, id: string) {
  if (!UUID.test(id)) throw new Error("Etiqueta no encontrada.");
  const [row] = await db.delete(contactTags).where(and(eq(contactTags.id, id), eq(contactTags.organizationId, orgId))).returning({ id: contactTags.id });
  if (!row) throw new Error("Etiqueta no encontrada.");
}

/** Only empty groups can be deleted, so tags are never lost by accident. */
export async function deleteTagGroup(db: DbClient, orgId: string, id: string) {
  if (!UUID.test(id)) throw new Error("Grupo no encontrado.");
  const [tag] = await db.select({ id: contactTags.id }).from(contactTags)
    .where(and(eq(contactTags.groupId, id), eq(contactTags.organizationId, orgId))).limit(1);
  if (tag) throw new Error("Primero borrá o mové las etiquetas del grupo.");
  const [row] = await db.delete(contactTagGroups).where(and(eq(contactTagGroups.id, id), eq(contactTagGroups.organizationId, orgId))).returning({ id: contactTagGroups.id });
  if (!row) throw new Error("Grupo no encontrado.");
}

// ─── Contact assignments ────────────────────────────────────────────────────

export async function listTagsForContacts(db: DbClient, orgId: string, contactIds: string[]): Promise<Map<string, ContactTag[]>> {
  const out = new Map<string, ContactTag[]>();
  if (!contactIds.length) return out;
  const rows = await db.select({
    contactId: contactTagAssignments.contactId, id: contactTags.id, name: contactTags.name, color: contactTags.color,
    groupId: contactTagGroups.id, groupName: contactTagGroups.name, groupColor: contactTagGroups.color,
  })
    .from(contactTagAssignments)
    .innerJoin(contactTags, and(eq(contactTags.id, contactTagAssignments.tagId), eq(contactTags.organizationId, orgId)))
    .innerJoin(contactTagGroups, and(eq(contactTagGroups.id, contactTags.groupId), eq(contactTagGroups.organizationId, orgId)))
    .where(and(eq(contactTagAssignments.organizationId, orgId), inArray(contactTagAssignments.contactId, contactIds)))
    .orderBy(asc(contactTagGroups.sortOrder), asc(contactTagGroups.name), asc(contactTags.sortOrder), asc(contactTags.name));
  for (const r of rows) {
    const list = out.get(r.contactId) ?? [];
    list.push({ id: r.id, name: r.name, color: normalizeTagColor(r.color) ?? normalizeTagColor(r.groupColor) ?? "slate", groupId: r.groupId, groupName: r.groupName });
    out.set(r.contactId, list);
  }
  return out;
}

/** Replaces the contact's tags. The viewer must be able to see the contact. */
export async function setContactTags(viewer: ContactViewer, contactId: string, tagIds: string[], client = defaultDb) {
  if (!Array.isArray(tagIds) || tagIds.some((id) => typeof id !== "string" || !UUID.test(id))) throw new Error("Etiqueta no válida.");
  const result = await client.transaction(async (tx) => {
    await getContact(viewer, contactId, tx);
    const orgId = viewer.organizationId;
    const current = (await tx.select({ tagId: contactTagAssignments.tagId }).from(contactTagAssignments)
      .where(and(eq(contactTagAssignments.organizationId, orgId), eq(contactTagAssignments.contactId, contactId)))).map((r) => r.tagId);
    const wanted = [...new Set([...tagIds, ...current])];
    const tags = wanted.length ? await tx.select({ id: contactTags.id, groupId: contactTags.groupId, isActive: contactTags.isActive, name: contactTags.name })
      .from(contactTags).where(and(eq(contactTags.organizationId, orgId), inArray(contactTags.id, wanted))) : [];
    const groupIds = [...new Set(tags.map((t) => t.groupId))];
    const groups = groupIds.length ? await tx.select({ id: contactTagGroups.id, name: contactTagGroups.name, isExclusive: contactTagGroups.isExclusive })
      .from(contactTagGroups).where(and(eq(contactTagGroups.organizationId, orgId), inArray(contactTagGroups.id, groupIds))) : [];
    const ids = validateTagSelection(tagIds, current, tags, groups);

    const toAdd = ids.filter((id) => !current.includes(id));
    const toRemove = current.filter((id) => !ids.includes(id));
    if (toRemove.length) {
      await tx.delete(contactTagAssignments).where(and(eq(contactTagAssignments.organizationId, orgId),
        eq(contactTagAssignments.contactId, contactId), inArray(contactTagAssignments.tagId, toRemove)));
    }
    if (toAdd.length) {
      await tx.insert(contactTagAssignments).values(toAdd.map((tagId) => ({ contactId, tagId, organizationId: orgId, createdById: viewer.id })))
        .onConflictDoNothing();
    }
    if (toAdd.length || toRemove.length) {
      const name = (id: string) => tags.find((t) => t.id === id)?.name ?? id;
      const parts = [toAdd.length ? `agregó ${toAdd.map(name).join(", ")}` : "", toRemove.length ? `quitó ${toRemove.map(name).join(", ")}` : ""].filter(Boolean);
      await tx.insert(activities).values({ organizationId: orgId, contactId, actorUserId: viewer.id, type: "contact_tags_changed",
        description: `Etiquetas: ${parts.join("; ")}`, metadata: { added: toAdd, removed: toRemove } });
    }
    return { added: toAdd, removed: toRemove.length };
  });
  if (result.added.length) {
    const { runAutomations } = await import("./automation");
    await runAutomations(client, viewer.organizationId, { type: "TAG_ADDED", contactId, tagIds: result.added });
  }
  return { added: result.added.length, removed: result.removed };
}

export { ContactAccessError };
