import Link from "next/link";
import { eq, desc } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { db, isDbConfigured } from "@/db";
import { assistantRuns } from "@/db/schema";
import { indexSeedRegistryByDocumentId } from "@/features/assistant/kb-admin";
import { KnowledgeBaseManager } from "@/features/assistant/knowledge-base-manager";
import { AssistantSettingsForms } from "@/features/assistant/settings-forms";
import { KnowledgePreviewPanel } from "@/features/assistant/knowledge-preview-panel";
import { AssistantSimulatorPanel } from "@/features/assistant/simulator-panel";
import {
  getAssistantOrgSettings,
  listKnowledgeCategories,
  listKnowledgeDocuments,
  loadKbSeedRegistry,
} from "@/features/assistant/settings-store";
import type { KnowledgeDocStatus } from "@/features/assistant/kb-admin";
import {
  aggregateAssistantCosts,
  isBudgetWarning,
} from "@/features/assistant/pricing";
import { canManageAssistant } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { getDefaultOrganizationId } from "@/lib/org";

export default async function AssistantSettingsPage() {
  await requireCapability(canManageAssistant);

  const orgId = await getDefaultOrganizationId();
  const settings = isDbConfigured()
    ? await getAssistantOrgSettings(db, orgId)
    : null;

  const docs = isDbConfigured()
    ? await listKnowledgeDocuments(db, orgId)
    : [];
  const cats = isDbConfigured()
    ? await listKnowledgeCategories(db, orgId)
    : [];
  const seedRegistry = isDbConfigured()
    ? await loadKbSeedRegistry(db, orgId)
    : null;
  const seedByDocId = indexSeedRegistryByDocumentId(
    seedRegistry?.documents ?? {}
  );

  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  let runs: Array<{
    model: string | null;
    estimatedCostUsd: string | null;
    assistantSkipped: boolean;
    createdAt: Date;
    conversationId: string | null;
    metadata: unknown;
  }> = [];
  if (isDbConfigured()) {
    runs = await db
      .select({
        model: assistantRuns.model,
        estimatedCostUsd: assistantRuns.estimatedCostUsd,
        assistantSkipped: assistantRuns.assistantSkipped,
        createdAt: assistantRuns.createdAt,
        conversationId: assistantRuns.conversationId,
        metadata: assistantRuns.metadata,
      })
      .from(assistantRuns)
      .where(eq(assistantRuns.organizationId, orgId))
      .orderBy(desc(assistantRuns.createdAt))
      .limit(500);
  }

  const today = aggregateAssistantCosts(runs, { from: dayAgo, to: now });
  const week = aggregateAssistantCosts(runs, { from: weekAgo, to: now });
  const month = aggregateAssistantCosts(runs, { from: monthStart, to: now });

  const warning =
    settings &&
    isBudgetWarning(
      month.totalCostUsd,
      settings.budget.monthlyAiBudgetUsd,
      settings.budget.warningThresholdPercent
    );

  const recentRuns = isDbConfigured()
    ? await db
        .select()
        .from(assistantRuns)
        .where(eq(assistantRuns.organizationId, orgId))
        .orderBy(desc(assistantRuns.createdAt))
        .limit(30)
    : [];

  const activeKbCount = docs.filter((d) => d.status === "ACTIVE").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asistente IA"
        description="Configuración de alcance cerrado, costos y knowledge base."
        actions={
          <Link
            href="/admin/assistant/pending"
            className="text-sm text-brand underline-offset-2 hover:underline"
          >
            Ver pendientes
          </Link>
        }
      />

      {!settings ? (
        <p className="text-sm text-muted-foreground">Base de datos no configurada.</p>
      ) : (
        <Tabs defaultValue="general">
          <TabsList className="flex h-auto flex-wrap gap-1">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="horarios">Horarios</TabsTrigger>
            <TabsTrigger value="kb">Knowledge Base</TabsTrigger>
            <TabsTrigger value="simulador">Simulador</TabsTrigger>
            <TabsTrigger value="respuestas">Respuestas</TabsTrigger>
            <TabsTrigger value="modelos">Modelos</TabsTrigger>
            <TabsTrigger value="costos">Costos</TabsTrigger>
            <TabsTrigger value="auditoria">Auditoría</TabsTrigger>
            <TabsTrigger value="pendientes">Pendientes</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Modo del asistente</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>
                  Modo actual: <Badge variant="outline">{settings.aiMode}</Badge>
                </p>
                <AssistantSettingsForms
                  section="general"
                  settings={settings}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="horarios">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Horarios comerciales</CardTitle>
              </CardHeader>
              <CardContent>
                <AssistantSettingsForms section="horarios" settings={settings} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="kb" className="space-y-4">
            <KnowledgeBaseManager
              aiMode={settings.aiMode}
              categories={cats.map((c) => ({
                id: c.id,
                name: c.name,
                slug: c.slug,
              }))}
              documents={docs.map((d) => ({
                id: d.id,
                title: d.title,
                body: d.body,
                status: d.status as KnowledgeDocStatus,
                version: d.version,
                categoryId: d.categoryId,
                updatedAt: d.updatedAt.toISOString(),
                fromSeed: seedByDocId.has(d.id),
              }))}
            />
          </TabsContent>

          <TabsContent value="simulador" className="space-y-6">
            <KnowledgePreviewPanel />
            <AssistantSimulatorPanel
              operationalAiMode={settings.aiMode}
              activeKbCount={activeKbCount}
              totalKbCount={docs.length}
            />
          </TabsContent>

          <TabsContent value="respuestas">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Respuestas automáticas determinísticas</CardTitle>
              </CardHeader>
              <CardContent>
                <AssistantSettingsForms section="respuestas" settings={settings} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="modelos">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Modelos</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  Modelo económico único (MVP):{" "}
                  <code className="text-xs">{settings.models.defaultModel}</code>
                </p>
                <p className="text-xs text-muted-foreground">
                  Sin GPT-5.4 flagship. Sin escalamiento automático. Provider mock hasta autorización live.
                </p>
                <AssistantSettingsForms section="modelos" settings={settings} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="costos" className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <CostCard label="Últimas 24h" bucket={today} />
              <CostCard label="7 días" bucket={week} />
              <CostCard label="Mes" bucket={month} warning={Boolean(warning)} />
            </div>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Presupuesto</CardTitle>
              </CardHeader>
              <CardContent>
                <AssistantSettingsForms section="costos" settings={settings} />
                <p className="mt-2 text-xs text-muted-foreground">
                  Llamadas evitadas (skipped) mes: {month.skipped}
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="auditoria">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Últimos assistant_runs</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-xs">
                  {recentRuns.map((r) => (
                    <li
                      key={r.id}
                      className="rounded border border-border px-2 py-1.5 font-mono"
                    >
                      {r.createdAt.toISOString()} · {r.status} · {r.scope}/{r.intent} ·
                      skip={String(r.assistantSkipped)} {r.skipReason ?? ""}
                      {(r.metadata as { executionMode?: string } | null)
                        ?.executionMode === "SIMULATION"
                        ? " · [Simulación]"
                        : ""}
                    </li>
                  ))}
                  {recentRuns.length === 0 && (
                    <li className="text-muted-foreground">Sin runs aún.</li>
                  )}
                </ul>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="pendientes">
            <Card>
              <CardContent className="pt-6">
                <Link
                  href="/admin/assistant/pending"
                  className="text-sm text-brand underline-offset-2 hover:underline"
                >
                  Abrir vista Pendientes de IA
                </Link>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function CostCard({
  label,
  bucket,
  warning,
}: {
  label: string;
  bucket: { totalCostUsd: number; runs: number; skipped: number };
  warning?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className={warning ? "font-semibold text-amber-700" : ""}>
          ${bucket.totalCostUsd.toFixed(4)} USD
        </p>
        <p className="text-xs text-muted-foreground">
          {bucket.runs} runs · {bucket.skipped} skipped
        </p>
      </CardContent>
    </Card>
  );
}
