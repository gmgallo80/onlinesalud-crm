import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { savePlanAction, saveProviderAction } from "@/features/settings/catalog-actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { getDefaultOrganizationId } from "@/lib/org";
import { requireCapability } from "@/lib/auth/require-auth";
import { listProvidersWithPlans } from "@/services/health-providers";

const input = "h-9 rounded-md border border-input bg-white px-2 text-sm";

export default async function ProvidersSettingsPage() {
  const session = await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Prepagas y planes" description="Base de datos no configurada." />;
  const providers = await listProvidersWithPlans(db, await getDefaultOrganizationId());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prepagas y planes"
        description="Catálogo para cotizar y reportar. Desactivar oculta la opción en formularios nuevos sin borrar el historial."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nueva prepaga</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveProviderAction} resetOnSuccess success="Prepaga creada" submitLabel="Agregar" className="flex flex-wrap items-end gap-2">
            <input name="name" required maxLength={80} placeholder="Nombre" className={input} />
            <input name="website" maxLength={200} placeholder="Sitio web (opcional)" className={input} />
            <input type="hidden" name="isActive" value="on" />
            <input type="hidden" name="sortOrder" value={providers.length} />
          </ActionForm>
        </CardContent>
      </Card>

      {providers.map((p) => (
        <Card key={p.id} className={p.isActive ? "" : "opacity-70"}>
          <CardHeader>
            <CardTitle className="text-base">
              {p.name} {p.isActive ? null : <span className="text-xs font-normal text-muted-foreground">(inactiva)</span>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ActionForm action={saveProviderAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={p.id} />
              <label className="text-xs text-muted-foreground">
                Nombre
                <input name="name" required maxLength={80} defaultValue={p.name} className={`${input} block`} />
              </label>
              <label className="text-xs text-muted-foreground">
                Sitio web
                <input name="website" maxLength={200} defaultValue={p.website ?? ""} className={`${input} block`} />
              </label>
              <label className="text-xs text-muted-foreground">
                Orden
                <input name="sortOrder" type="number" defaultValue={p.sortOrder} className={`${input} block w-20`} />
              </label>
              <label className="flex items-center gap-1 pb-2 text-sm">
                <input type="checkbox" name="isActive" defaultChecked={p.isActive} /> Activa
              </label>
            </ActionForm>

            <div className="space-y-2">
              <p className="text-sm font-medium">Planes</p>
              {p.plans.map((pl) => (
                <ActionForm key={pl.id} action={savePlanAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={pl.id} />
                  <input type="hidden" name="providerId" value={p.id} />
                  <input name="name" required maxLength={80} defaultValue={pl.name} className={input} aria-label="Nombre del plan" />
                  <input name="code" maxLength={40} defaultValue={pl.code ?? ""} placeholder="Código" className={`${input} w-28`} aria-label="Código" />
                  <input name="sortOrder" type="number" defaultValue={pl.sortOrder} className={`${input} w-20`} aria-label="Orden" />
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" name="isActive" defaultChecked={pl.isActive} /> Activo
                  </label>
                </ActionForm>
              ))}
              <ActionForm action={savePlanAction} resetOnSuccess success="Plan agregado" submitLabel="Agregar plan" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="providerId" value={p.id} />
                <input type="hidden" name="isActive" value="on" />
                <input type="hidden" name="sortOrder" value={p.plans.length} />
                <input name="name" required maxLength={80} placeholder="Nuevo plan" className={input} />
              </ActionForm>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
