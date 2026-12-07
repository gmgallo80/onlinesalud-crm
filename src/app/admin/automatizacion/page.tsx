import Link from "next/link";
import { desc, eq } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { automationExecutions, automationRules } from "@/db/automation";
import { contacts } from "@/db/schema";
import { CampaignBuilder } from "@/features/automation/campaign-builder";
import { describeRule } from "@/features/automation/describe";
import { RulesList, type BuilderOptions, type RuleDraft, type RuleRow } from "@/features/automation/rule-builder";
import type { ActionType, TriggerType } from "@/features/automation/types";
import { listTemplates } from "@/integrations/whatsapp/templates";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { formatDateTime } from "@/lib/datetime";
import { getDefaultOrganizationId } from "@/lib/org";
import { cn, displayName } from "@/lib/utils";
import { listTagCatalog } from "@/services/contact-tags";
import { listEmailTemplates } from "@/services/email";
import { listCampaigns } from "@/services/outreach";
import { listBoardSources } from "@/services/pipeline-board";
import { getStageLabels } from "@/services/stage-labels";
import { PIPELINE_STAGES, TASK_PRIORITY_LABELS, TASK_TYPE_LABELS, type TaskPriority, type TaskType } from "@/types";

const TABS = { reglas: "Reglas", campanas: "Campañas por etiquetas", historial: "Historial" } as const;
const CHANNEL_LABELS: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", TASK: "Tareas" };
const STATUS_LABELS: Record<string, string> = { OK: "Hecho", FAILED: "Error", SKIPPED: "Omitido", SENT: "Enviada", PARTIAL: "Parcial" };

function toStrings(o: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v == null ? "" : String(v)]));
}

export default async function AutomationPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireCapability(canManageCatalog);
  if (!isDbConfigured()) return <PageHeader title="Automatización" description="Base de datos no configurada." />;
  const tabParam = (await searchParams).tab;
  const tab = tabParam && tabParam in TABS ? (tabParam as keyof typeof TABS) : "reglas";
  const orgId = await getDefaultOrganizationId();
  const [stageLabels, tagCatalog, emailTemplates, sources, rules] = await Promise.all([
    getStageLabels(db, orgId),
    listTagCatalog(db, orgId),
    listEmailTemplates(db, orgId),
    listBoardSources(db, orgId).catch(() => []),
    db.select().from(automationRules).where(eq(automationRules.organizationId, orgId)).orderBy(desc(automationRules.createdAt)),
  ]);
  const wa = listTemplates();
  const options: BuilderOptions = {
    stages: PIPELINE_STAGES.map((s) => ({ value: s, label: stageLabels[s] })),
    tags: tagCatalog.filter((g) => g.tags.some((t) => t.isActive)).map((g) => ({ group: g.name, options: g.tags.filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name })) })),
    sources: sources.map((s) => ({ value: s, label: s })),
    emailTemplates: emailTemplates.filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name })),
    waTemplates: wa.map((t) => ({ value: t.key, label: `${t.label}${t.approved ? "" : " (sin aprobar)"}`, disabled: false })),
    taskTypes: (Object.keys(TASK_TYPE_LABELS) as TaskType[]).map((t) => ({ value: t, label: TASK_TYPE_LABELS[t] })),
    priorities: (Object.keys(TASK_PRIORITY_LABELS) as TaskPriority[]).map((p) => ({ value: p, label: TASK_PRIORITY_LABELS[p] })),
  };
  const tagName = new Map(tagCatalog.flatMap((g) => g.tags.map((t) => [t.id, `«${t.name}»`] as const)));
  const names = {
    stage: (c: string) => stageLabels[c as keyof typeof stageLabels] ?? c,
    tag: (id: string) => tagName.get(id) ?? "(etiqueta borrada)",
    emailTemplate: (id: string) => emailTemplates.find((t) => t.id === id)?.name ?? "(plantilla borrada)",
    waTemplate: (k: string) => wa.find((t) => t.key === k)?.label ?? k,
  };
  const ruleRows: RuleRow[] = rules.map((r) => ({
    id: r.id,
    name: r.name,
    isActive: r.isActive,
    runCount: r.runCount,
    lastRunAt: r.lastRunAt ? formatDateTime(r.lastRunAt) : null,
    summary: describeRule(r.triggerType, r.triggerConfig, r.actionType, r.actionConfig, names),
    draft: { id: r.id, name: r.name, triggerType: r.triggerType as TriggerType, trigger: toStrings(r.triggerConfig), actionType: r.actionType as ActionType, action: toStrings(r.actionConfig) } satisfies RuleDraft,
  }));

  const executions = tab === "historial"
    ? await db.select({ id: automationExecutions.id, status: automationExecutions.status, detail: automationExecutions.detail, createdAt: automationExecutions.createdAt, leadId: automationExecutions.leadId, contactId: automationExecutions.contactId, rule: automationRules.name, firstName: contacts.firstName, lastName: contacts.lastName })
        .from(automationExecutions).innerJoin(automationRules, eq(automationRules.id, automationExecutions.ruleId))
        .leftJoin(contacts, eq(contacts.id, automationExecutions.contactId))
        .where(eq(automationExecutions.organizationId, orgId)).orderBy(desc(automationExecutions.createdAt)).limit(200)
    : [];
  const campaigns = tab === "campanas" ? await listCampaigns(db, orgId) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automatización"
        description="Reglas para que cada oportunidad tenga su próximo paso (tareas, etiquetas, mensajes) y campañas a los contactos según sus etiquetas."
      />
      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5">
        {Object.entries(TABS).map(([k, v]) => (
          <Link key={k} href={`/admin/automatizacion?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={cn("shrink-0 rounded-lg px-4 py-2 text-sm font-medium", tab === k ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-50")}>{v}</Link>
        ))}
      </nav>

      {tab === "reglas" ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">Las reglas se aplican al momento (nueva oportunidad, cambio de etapa, etiqueta) y las de días sin movimiento cada 10 minutos. Las etiquetas que agrega una regla no disparan otras reglas.</p>
          <RulesList rules={ruleRows} options={options} />
        </div>
      ) : null}

      {tab === "campanas" ? (
        <div className="space-y-6">
          <CampaignBuilder options={options} />
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Campaña</th><th className="px-3 py-2">Canal</th><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Contactos</th><th className="px-3 py-2">Enviados</th><th className="px-3 py-2">Omitidos</th><th className="px-3 py-2">Errores</th></tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100">
                    <td className="px-3 py-2"><Link href={`/admin/automatizacion/campanas/${c.id}`} className="font-medium text-teal-800 hover:underline">{c.name}</Link></td>
                    <td className="px-3 py-2">{CHANNEL_LABELS[c.channel] ?? c.channel}</td>
                    <td className="px-3 py-2">{formatDateTime(c.createdAt)}</td>
                    <td className="px-3 py-2">{c.recipients}</td>
                    <td className="px-3 py-2">{c.sent}</td>
                    <td className="px-3 py-2">{c.skipped}</td>
                    <td className="px-3 py-2">{c.failed}</td>
                  </tr>
                ))}
                {!campaigns.length ? <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">Todavía no hay campañas.</td></tr> : null}
              </tbody>
            </table>
          </section>
        </div>
      ) : null}

      {tab === "historial" ? (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Regla</th><th className="px-3 py-2">Contacto</th><th className="px-3 py-2">Resultado</th><th className="px-3 py-2">Detalle</th></tr>
            </thead>
            <tbody>
              {executions.map((e) => (
                <tr key={e.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{formatDateTime(e.createdAt)}</td>
                  <td className="px-3 py-2">{e.rule}</td>
                  <td className="px-3 py-2">{e.leadId ? <Link href={`/admin/leads/${e.leadId}`} className="text-teal-800 hover:underline">{displayName(e.firstName, e.lastName)}</Link> : displayName(e.firstName, e.lastName)}</td>
                  <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", e.status === "OK" ? "bg-emerald-50 text-emerald-800" : e.status === "FAILED" ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600")}>{STATUS_LABELS[e.status] ?? e.status}</span></td>
                  <td className="px-3 py-2 text-slate-500">{e.detail ?? ""}</td>
                </tr>
              ))}
              {!executions.length ? <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">Todavía no se ejecutó ninguna regla.</td></tr> : null}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
