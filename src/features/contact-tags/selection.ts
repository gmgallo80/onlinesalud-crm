export const MAX_TAGS_PER_CONTACT = 30;

export type SelectableTag = { id: string; groupId: string; isActive: boolean; name: string };
export type SelectableGroup = { id: string; name: string; isExclusive: boolean };

/**
 * Validates a requested tag set: tags must exist in the org, inactive tags can only be
 * kept (not newly added), and exclusive groups allow at most one tag. Returns the deduped ids.
 */
export function validateTagSelection(
  requested: string[],
  current: string[],
  tags: SelectableTag[],
  groups: SelectableGroup[]
): string[] {
  const ids = [...new Set(requested)];
  if (ids.length > MAX_TAGS_PER_CONTACT) throw new Error(`Máximo ${MAX_TAGS_PER_CONTACT} etiquetas por contacto.`);
  const byId = new Map(tags.map((t) => [t.id, t]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const had = new Set(current);
  const perGroup = new Map<string, number>();
  for (const id of ids) {
    const tag = byId.get(id);
    if (!tag) throw new Error("Etiqueta no válida.");
    if (!tag.isActive && !had.has(id)) throw new Error(`La etiqueta "${tag.name}" está desactivada.`);
    perGroup.set(tag.groupId, (perGroup.get(tag.groupId) ?? 0) + 1);
  }
  for (const [groupId, n] of perGroup) {
    const group = groupById.get(groupId);
    if (group?.isExclusive && n > 1) throw new Error(`En "${group.name}" se puede elegir una sola etiqueta.`);
  }
  return ids;
}
