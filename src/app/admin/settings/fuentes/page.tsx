import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { DeleteButton } from "@/features/contact-tags/delete-button";
import { deleteLeadSourceAction, saveLeadSourceAction } from "@/features/lead-sources/actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { env } from "@/lib/env";
import { getDefaultOrganizationId } from "@/lib/org";
import { listLeadSources } from "@/services/lead-sources";
import { listSellers } from "@/services/sales";

const input = "h-9 rounded-md border border-input bg-white px-2 text-sm";

export default async function LeadSourcesPage() {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Fuentes de prospectos" description="Base de datos no configurada." />;
  const orgId = await getDefaultOrganizationId();
  const [sources, sellers] = await Promise.all([listLeadSources(db, orgId), listSellers(db, orgId)]);
  const active = sellers.filter((u) => u.isActive);
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const SellerSelect = ({ value }: { value: string | null }) => (
    <select name="sellerId" defaultValue={value ?? ""} className={input} aria-label="Vendedor por defecto">
      <option value="">Sin asignar</option>
      {active.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
    </select>
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Fuentes de prospectos"
        description="Cada fuente tiene su dirección (webhook) y su clave. Configurala en Zapier, Make, Elegimejor, Datex o el formulario que mande los prospectos. El nombre de la fuente aparece en los filtros del tablero."
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nueva fuente</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveLeadSourceAction} resetOnSuccess success="Fuente creada" submitLabel="Crear" className="flex flex-wrap items-end gap-2">
            <input name="name" required maxLength={60} placeholder="Ej. Elegimejor_Avalian" className={input} />
            <SellerSelect value={null} />
            <input type="hidden" name="active" value="on" />
          </ActionForm>
        </CardContent>
      </Card>
      {sources.map((s) => {
        const url = `${base}/api/webhooks/leads/${s.key}`;
        return (
          <Card key={s.key} className={s.active ? "" : "opacity-70"}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">{s.name}</CardTitle>
              <DeleteButton action={deleteLeadSourceAction} id={s.key} label="Borrar fuente" />
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="space-y-1 rounded-md bg-slate-50 p-3 font-mono text-xs">
                <p><span className="text-slate-500">POST</span> {url}</p>
                <p><span className="text-slate-500">Authorization: Bearer</span> {s.token}</p>
              </div>
              <ActionForm action={saveLeadSourceAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="key" value={s.key} />
                <input name="name" required maxLength={60} defaultValue={s.name} className={input} aria-label="Nombre" />
                <SellerSelect value={s.sellerId} />
                <label className="flex items-center gap-1"><input type="checkbox" name="active" defaultChecked={s.active} /> Activa</label>
                <label className="flex items-center gap-1 text-amber-800"><input type="checkbox" name="rotate" /> Generar clave nueva</label>
              </ActionForm>
            </CardContent>
          </Card>
        );
      })}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Campos que acepta</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>JSON o formulario. Obligatorio: <code>telefono</code> (o <code>phone</code>).</p>
          <p>Opcionales: <code>nombre</code>, <code>apellido</code> o <code>nombre_completo</code>; <code>email</code>; <code>edades</code> (&quot;42, 40, 8&quot;) o <code>edad</code> y <code>edad_conyuge</code>; <code>situacion</code> (particular, relación de dependencia, monotributo…); <code>provincia</code> / <code>zona</code>; <code>prepaga</code>; <code>comentarios</code>; <code>pedido</code> (número externo).</p>
          <p>Si el teléfono ya existe se suma una oportunidad nueva al mismo contacto.</p>
        </CardContent>
      </Card>
    </div>
  );
}
