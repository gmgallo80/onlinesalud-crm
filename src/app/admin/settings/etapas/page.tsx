import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { saveStageLabelsAction } from "@/features/settings/catalog-actions";
import { ActionForm } from "@/features/settings/catalog-forms";
import { canManageCatalog } from "@/lib/auth/policies";
import { getDefaultOrganizationId } from "@/lib/org";
import { requireCapability } from "@/lib/auth/require-auth";
import { getStageLabels } from "@/services/stage-labels";
import { LEAD_STAGE_LABELS, PIPELINE_STAGES } from "@/types";

export default async function StageLabelsPage() {
  const session = await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Etapas del pipeline" description="Base de datos no configurada." />;
  const labels = await getStageLabels(db, await getDefaultOrganizationId());
  return (
    <div className="space-y-6">
      <PageHeader
        title="Etapas del pipeline"
        description="Cambiá cómo se llama cada etapa. El orden y el significado (ganada / perdida) son fijos; dejá vacío para volver al nombre original."
      />
      <Card>
        <CardContent className="pt-6">
          <ActionForm action={saveStageLabelsAction} className="max-w-md space-y-3">
            {PIPELINE_STAGES.map((stage) => (
              <label key={stage} className="block text-xs text-muted-foreground">
                {LEAD_STAGE_LABELS[stage]}
                {stage === "WON" ? " (ganada)" : stage === "LOST" ? " (perdida)" : ""}
                <input
                  name={stage}
                  maxLength={40}
                  defaultValue={labels[stage] === LEAD_STAGE_LABELS[stage] ? "" : labels[stage]}
                  placeholder={LEAD_STAGE_LABELS[stage]}
                  className="mt-1 block h-9 w-full rounded-md border border-input bg-white px-2 text-sm text-foreground"
                />
              </label>
            ))}
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
