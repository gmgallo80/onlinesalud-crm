import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { saveCommissionDefaultAction, saveSellerCommissionAction } from "@/features/sales/actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";
import { getCommissionSettings, listSellers } from "@/services/sales";
import { USER_ROLE_LABELS } from "@/types";

const input = "h-9 w-24 rounded-md border border-input bg-white px-2 text-sm";

export default async function CommissionSettingsPage() {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Comisiones" description="Base de datos no configurada." />;
  const orgId = await getDefaultOrganizationId();
  const [{ defaultPct }, sellers] = await Promise.all([getCommissionSettings(db, orgId), listSellers(db, orgId)]);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Comisiones"
        description="El % se copia a cada venta nueva cuando la oportunidad pasa a Alta aprobada: primero el del vendedor y, si no tiene, el general. Después se puede ajustar en cada venta."
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">% general</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveCommissionDefaultAction} className="flex items-end gap-2">
            <label className="text-xs text-muted-foreground">
              % sobre la facturación comisionable
              <input name="defaultPct" inputMode="decimal" defaultValue={defaultPct ?? ""} placeholder="Ej. 10" className={`${input} block`} />
            </label>
          </ActionForm>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Por vendedor</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sellers.filter((u) => u.isActive).map((u) => (
            <ActionForm key={u.id} action={saveSellerCommissionAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="userId" value={u.id} />
              <span className="w-56 truncate text-sm">{u.fullName} <span className="text-xs text-muted-foreground">· {USER_ROLE_LABELS[u.role]}</span></span>
              <input name="pct" inputMode="decimal" defaultValue={u.commissionPct != null ? String(Number(u.commissionPct)) : ""} placeholder={defaultPct ? `${defaultPct} (general)` : "—"} className={input} aria-label={`% de ${u.fullName}`} />
            </ActionForm>
          ))}
          <p className="pt-2 text-xs text-muted-foreground">Dejá vacío para usar el % general.</p>
        </CardContent>
      </Card>
    </div>
  );
}
