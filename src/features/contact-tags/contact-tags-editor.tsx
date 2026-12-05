"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { setContactTagsAction } from "./actions";
import { tagChipClass } from "./colors";
import { TagChip } from "./tag-chip";

type Group = {
  id: string;
  name: string;
  isExclusive: boolean;
  tags: { id: string; name: string; color: string; isActive: boolean }[];
};

export function ContactTagsEditor({
  contactId,
  assigned,
  groups,
  canEdit,
}: {
  contactId: string;
  assigned: { id: string; name: string; color: string; groupName: string }[];
  groups: Group[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>(assigned.map((t) => t.id));
  const [pending, startTransition] = useTransition();
  const assignedIds = new Set(assigned.map((t) => t.id));

  function toggle(group: Group, tagId: string) {
    setSelected((cur) => {
      if (cur.includes(tagId)) return cur.filter((id) => id !== tagId);
      const groupTagIds = new Set(group.tags.map((t) => t.id));
      const base = group.isExclusive ? cur.filter((id) => !groupTagIds.has(id)) : cur;
      return [...base, tagId];
    });
  }

  function save() {
    startTransition(async () => {
      const r = await setContactTagsAction(contactId, selected);
      if (r.ok) {
        toast.success("Etiquetas guardadas");
        setEditing(false);
        router.refresh();
      } else toast.error(r.error);
    });
  }

  const visibleGroups = groups
    .map((g) => ({ ...g, tags: g.tags.filter((t) => t.isActive || assignedIds.has(t.id)) }))
    .filter((g) => g.tags.length);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Etiquetas</h2>
        {canEdit && !editing && visibleGroups.length > 0 ? (
          <button type="button" className="text-sm font-medium text-teal-700" onClick={() => { setSelected(assigned.map((t) => t.id)); setEditing(true); }}>
            Editar
          </button>
        ) : null}
      </div>

      {!editing ? (
        assigned.length ? (
          <div className="flex flex-wrap gap-1.5">
            {assigned.map((t) => <TagChip key={t.id} name={t.name} color={t.color} title={t.groupName} />)}
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            {visibleGroups.length ? "Sin etiquetas." : "Todavía no hay etiquetas. Se crean en Configuración → Etiquetas."}
          </p>
        )
      ) : (
        <div className="space-y-4">
          {visibleGroups.map((g) => (
            <fieldset key={g.id}>
              <legend className="mb-1.5 text-xs font-medium text-slate-500">
                {g.name}{g.isExclusive ? " · elegí una" : ""}
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {g.tags.map((t) => {
                  const on = selected.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(g, t.id)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                        on ? tagChipClass(t.color) : "border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-400",
                        !t.isActive && "opacity-60"
                      )}
                    >
                      {on ? "✓ " : ""}{t.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="flex gap-2">
            <button type="button" disabled={pending} onClick={save} className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {pending ? "Guardando…" : "Guardar"}
            </button>
            <button type="button" disabled={pending} onClick={() => setEditing(false)} className="rounded-lg border px-3 py-2 text-sm">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
