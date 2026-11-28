import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { EMAIL_TEMPLATE_VARIABLES } from "@/features/email/render";
import { saveEmailTemplateAction } from "@/features/settings/catalog-actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { getDefaultOrganizationId } from "@/lib/org";
import { requireCapability } from "@/lib/auth/require-auth";
import { listEmailTemplates } from "@/services/email";

const input = "block w-full rounded-md border border-input bg-white px-2 py-1.5 text-sm";

function TemplateFields({ t }: { t?: { id: string; name: string; subject: string; body: string; isActive: boolean } }) {
  return (
    <div className="mb-3 space-y-2">
      {t ? <input type="hidden" name="id" value={t.id} /> : null}
      <label className="block text-xs text-muted-foreground">
        Nombre
        <input name="name" required maxLength={120} defaultValue={t?.name} className={input} />
      </label>
      <label className="block text-xs text-muted-foreground">
        Asunto
        <input name="subject" required maxLength={200} defaultValue={t?.subject} className={input} />
      </label>
      <label className="block text-xs text-muted-foreground">
        Texto
        <textarea name="body" required rows={8} maxLength={20000} defaultValue={t?.body} className={input} />
      </label>
      <label className="flex items-center gap-1 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={t ? t.isActive : true} /> Activa
      </label>
    </div>
  );
}

export default async function EmailTemplatesPage() {
  const session = await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Plantillas de email" description="Base de datos no configurada." />;
  const templates = await listEmailTemplates(db, await getDefaultOrganizationId());

  return (
    <div className="space-y-6">
      <PageHeader title="Plantillas de email" description="El vendedor elige una plantilla desde la oportunidad y puede editar el texto antes de enviar." />
      <Card>
        <CardContent className="pt-6 text-sm">
          <p className="font-medium">Variables disponibles</p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {Object.entries(EMAIL_TEMPLATE_VARIABLES).map(([k, v]) => (
              <li key={k}>
                <code className="font-mono text-xs">{`{{${k}}}`}</code> — {v}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {templates.map((t) => (
        <Card key={t.id}>
          <CardHeader>
            <CardTitle className="text-base">{t.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveEmailTemplateAction}>
              <TemplateFields t={t} />
            </ActionForm>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nueva plantilla</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveEmailTemplateAction} resetOnSuccess success="Plantilla creada" submitLabel="Crear plantilla">
            <TemplateFields />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
