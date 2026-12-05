import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { deleteTagAction, deleteTagGroupAction, saveTagAction, saveTagGroupAction } from "@/features/contact-tags/actions";
import { TAG_COLORS, TAG_COLOR_KEYS } from "@/features/contact-tags/colors";
import { DeleteButton } from "@/features/contact-tags/delete-button";
import { TagChip } from "@/features/contact-tags/tag-chip";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { listTagCatalog } from "@/services/contact-tags";

const input = "h-9 rounded-md border border-input bg-white px-2 text-sm";

function ColorSelect({ name, defaultValue, allowInherit }: { name: string; defaultValue: string | null; allowInherit?: boolean }) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} className={input} aria-label="Color">
      {allowInherit ? <option value="">Color del grupo</option> : null}
      {TAG_COLOR_KEYS.map((k) => <option key={k} value={k}>{TAG_COLORS[k].label}</option>)}
    </select>
  );
}

export default async function TagsSettingsPage() {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Etiquetas de contactos" description="Base de datos no configurada." />;
  const groups = await listTagCatalog(db, await getDefaultOrganizationId(), { withUsage: true });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Etiquetas de contactos"
        description="Organizá las etiquetas en grupos (por ejemplo Interés, Origen, Temperatura). En un grupo de opción única cada contacto lleva como máximo una etiqueta. Desactivar una etiqueta la oculta para nuevas asignaciones sin quitarla de los contactos."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nuevo grupo</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveTagGroupAction} resetOnSuccess success="Grupo creado" submitLabel="Agregar" className="flex flex-wrap items-end gap-2">
            <input name="name" required maxLength={40} placeholder="Nombre del grupo" className={input} />
            <ColorSelect name="color" defaultValue="teal" />
            <label className="flex items-center gap-1 pb-2 text-sm">
              <input type="checkbox" name="isExclusive" /> Opción única
            </label>
            <input type="hidden" name="sortOrder" value={groups.length} />
          </ActionForm>
        </CardContent>
      </Card>

      {groups.length === 0 ? (
        <p className="rounded-lg bg-slate-50 p-6 text-sm text-slate-500">Todavía no hay grupos. Creá el primero arriba.</p>
      ) : null}

      {groups.map((g) => (
        <Card key={g.id}>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">
              {g.name}
              {g.isExclusive ? <span className="ml-2 text-xs font-normal text-muted-foreground">opción única</span> : null}
            </CardTitle>
            {g.tags.length === 0 ? <DeleteButton action={deleteTagGroupAction} id={g.id} label="Borrar grupo" /> : null}
          </CardHeader>
          <CardContent className="space-y-4">
            <ActionForm action={saveTagGroupAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={g.id} />
              <label className="text-xs text-muted-foreground">
                Nombre
                <input name="name" required maxLength={40} defaultValue={g.name} className={`${input} block`} />
              </label>
              <label className="text-xs text-muted-foreground">
                Color
                <span className="block"><ColorSelect name="color" defaultValue={g.color} /></span>
              </label>
              <label className="text-xs text-muted-foreground">
                Orden
                <input name="sortOrder" type="number" defaultValue={g.sortOrder} className={`${input} block w-20`} />
              </label>
              <label className="flex items-center gap-1 pb-2 text-sm">
                <input type="checkbox" name="isExclusive" defaultChecked={g.isExclusive} /> Opción única
              </label>
            </ActionForm>

            <div className="space-y-2">
              <p className="text-sm font-medium">Etiquetas</p>
              {g.tags.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center gap-2">
                  <TagChip name={t.name} color={t.color} className={t.isActive ? "w-32" : "w-32 opacity-60"} />
                  <ActionForm action={saveTagAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="groupId" value={g.id} />
                    <input name="name" required maxLength={40} defaultValue={t.name} className={input} aria-label="Nombre de la etiqueta" />
                    <ColorSelect name="color" defaultValue={t.ownColor} allowInherit />
                    <input name="sortOrder" type="number" defaultValue={t.sortOrder} className={`${input} w-20`} aria-label="Orden" />
                    <label className="flex items-center gap-1 text-sm">
                      <input type="checkbox" name="isActive" defaultChecked={t.isActive} /> Activa
                    </label>
                  </ActionForm>
                  <span className="text-xs text-muted-foreground">{t.usage} {t.usage === 1 ? "contacto" : "contactos"}</span>
                  <DeleteButton action={deleteTagAction} id={t.id} confirmLabel={t.usage ? `¿Quitar de ${t.usage} y borrar?` : "¿Seguro? Borrar"} />
                </div>
              ))}
              <ActionForm action={saveTagAction} resetOnSuccess success="Etiqueta agregada" submitLabel="Agregar etiqueta" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="groupId" value={g.id} />
                <input type="hidden" name="isActive" value="on" />
                <input type="hidden" name="sortOrder" value={g.tags.length} />
                <input name="name" required maxLength={40} placeholder="Nueva etiqueta" className={input} />
                <ColorSelect name="color" defaultValue={null} allowInherit />
              </ActionForm>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
