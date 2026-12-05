import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { saveInactivityRulesAction } from "@/features/cementerio/actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { getInactivityRules } from "@/services/inactivity";
import { getStageLabels } from "@/services/stage-labels";

const input = "mt-1 block h-9 w-24 rounded-md border border-input bg-white px-2 text-sm text-foreground";

export default async function InactivitySettingsPage() {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Reglas de inactividad" description="Base de datos no configurada." />;
  const orgId = await getDefaultOrganizationId();
  const [rules, labels] = await Promise.all([getInactivityRules(db, orgId), getStageLabels(db, orgId)]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Reglas de inactividad"
        description="Mueven solas las oportunidades que nadie tocó (ni el vendedor ni el cliente). Se aplican cada 10 minutos al abrir el tablero o las listas, y al guardar esta página."
      />
      <Card>
        <CardContent className="pt-6">
          <ActionForm action={saveInactivityRulesAction} success="Reglas guardadas y aplicadas" className="max-w-xl space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="enabled" defaultChecked={rules.enabled} /> Reglas activas
            </label>
            <label className="block text-sm">
              {labels.CONTACTED} → Nunca respondieron (días sin movimiento)
              <input name="contactedDays" type="number" min={1} max={3650} defaultValue={rules.contactedDays} className={input} />
            </label>
            <label className="block text-sm">
              {labels.QUOTED} → Nunca respondieron (días sin movimiento)
              <input name="quotedDays" type="number" min={1} max={3650} defaultValue={rules.quotedDays} className={input} />
            </label>
            <label className="block text-sm">
              Nunca respondieron → Cementerio (días)
              <input name="noResponseArchiveDays" type="number" min={1} max={3650} defaultValue={rules.noResponseArchiveDays} className={input} />
            </label>
            <label className="block text-sm">
              {labels.LOST} por otro motivo → Cementerio (días)
              <input name="lostArchiveDays" type="number" min={1} max={3650} defaultValue={rules.lostArchiveDays} className={input} />
            </label>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>&quot;Nunca respondieron&quot; es {labels.LOST} con el motivo &quot;No respondió&quot;; queda registrado en el historial.</li>
              <li>{labels.NEW}, {labels.DOCUMENTATION}, {labels.SUBMITTED} y {labels.WON} nunca se mueven solas.</li>
              <li>Desde el Cementerio se reactivan: vuelven a {labels.CONTACTED} con el reloj en cero.</li>
            </ul>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
