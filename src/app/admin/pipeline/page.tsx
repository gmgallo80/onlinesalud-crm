import { withBase } from "@/lib/base-path";
import Link from "next/link";

import { PageHeader } from "@/components/admin/page-header";
import { db, isDbConfigured } from "@/db";
import { LiveRefresh } from "@/features/leads/live-refresh";
import { PipelineBoard, type PipelineColumn, type PipelineLeadCard } from "@/features/leads/pipeline-board";
import { canAssignLead, canViewAllLeads, isAgent } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { applyInactivityRules } from "@/services/inactivity";
import {
  BOARD_ACTION_FILTERS,
  BOARD_COLUMNS,
  BOARD_DATE_PRESETS,
  WON_VISIBLE_DAYS,
  listBoardSources,
  loadBoard,
  parseBoardFilters,
  type BoardCard,
  type BoardColumn,
} from "@/services/pipeline-board";
import { listSellers } from "@/services/sales";
import { getStageLabels } from "@/services/stage-labels";
import { INCOME_TYPE_LABELS, INCOME_TYPES_LIST, LEAD_STAGE_LABELS, type LeadStage } from "@/types";

const select = "h-9 rounded-md border border-slate-200 bg-white px-2 text-sm";

function toCard(c: BoardCard): PipelineLeadCard {
  return {
    id: c.id, stage: c.stage, score: c.score, scoreBand: c.scoreBand, firstName: c.firstName, lastName: c.lastName,
    familySummary: c.familySummary, capitas: c.capitas, zone: c.zone, provider: c.provider, plan: c.plan, quotedAmount: c.quotedAmount,
    assigneeName: c.assigneeName, createdAt: c.createdAt.toISOString(), isNew: c.isNew, responded: c.responded, interested: c.interested,
    quotedWithoutPlan: c.quotedWithoutPlan, actionState: c.actionState, nextActionAt: c.nextActionAt?.toISOString() ?? null,
  };
}

export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAuth();
  const params = await searchParams;
  const filters = parseBoardFilters(params);
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const seeAll = canViewAllLeads(session.role);

  let cards: BoardCard[] = [];
  let stageLabels: Record<LeadStage, string> = LEAD_STAGE_LABELS;
  let sellers: { id: string; fullName: string; isActive: boolean }[] = [];
  let sources: string[] = [];
  if (isDbConfigured()) {
    await applyInactivityRules(db, orgId).catch(() => undefined);
    [cards, stageLabels, sellers, sources] = await Promise.all([
      loadBoard(db, { orgId, role: session.role, dbUserId, filters }).catch(() => []),
      getStageLabels(db, orgId),
      seeAll ? listSellers(db, orgId) : Promise.resolve([]),
      listBoardSources(db, orgId).catch(() => []),
    ]);
  }

  const columnLabel = (key: BoardColumn): string =>
    key === "RECONTACTED" ? "Recontactados" : key === "NO_RESPONSE" ? "Nunca respondieron" : key === "DISCARDED" ? "Descartados" : stageLabels[key];
  const columns: PipelineColumn[] = BOARD_COLUMNS.map((key) => ({
    key,
    label: columnLabel(key),
    hint: key === "RECONTACTED" ? "Volvieron por una campaña y aceptaron; siguen el flujo desde acá" : key === "WON" ? `Visibles ${WON_VISIBLE_DAYS} días después de la última modificación` : key === "NO_RESPONSE" || key === "DISCARDED" ? "Pasan a Archivados según las reglas de inactividad" : undefined,
    cards: cards.filter((c) => c.column === key).map(toCard),
  }));
  const newCount = cards.filter((c) => c.column === "NEW").length;
  const qs = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const active = (k: string, v: string) => qs.get(k) === v;
  const toggle = (k: string, v: string) => {
    const next = new URLSearchParams(qs);
    if (next.get(k) === v) next.delete(k);
    else next.set(k, v);
    return `/admin/pipeline?${next}`;
  };
  const chip = (on: boolean) => `inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-medium ${on ? "border-teal-600 bg-teal-600 text-white" : "border-slate-200 bg-white text-slate-600"}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title={isAgent(session.role) ? "Mi tablero comercial" : "Tablero comercial"}
        description={`${cards.length} oportunidades${seeAll ? ` · ${new Set(cards.map((c) => c.assigneeId).filter(Boolean)).size} vendedores` : ""}. Se actualiza solo cada 30 segundos.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <LiveRefresh newCount={newCount} />
            <a href={withBase(`/admin/pipeline/export?${qs}`)} className="inline-flex min-h-9 items-center rounded-md border border-slate-200 bg-white px-3 text-sm">📥 Exportar Excel</a>
            {canAssignLead(session.role) ? <Link href="/admin/leads/new" className="inline-flex min-h-9 items-center rounded-md bg-teal-700 px-3 text-sm font-semibold text-white">+ Nueva oportunidad</Link> : null}
          </div>
        }
      />

      <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
        {seeAll ? (
          <select name="vendedor" defaultValue={filters.sellerId ?? ""} className={select} aria-label="Vendedor">
            <option value="">Todos los vendedores</option>
            {sellers.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
            <option value="_sin">— Sin vendedor —</option>
          </select>
        ) : null}
        <select name="fuente" defaultValue={filters.source ?? ""} className={select} aria-label="Fuente">
          <option value="">Todas las fuentes</option>
          {sources.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select name="situacion" defaultValue={filters.incomeType ?? ""} className={select} aria-label="Situación">
          <option value="">Todas las situaciones</option>
          {INCOME_TYPES_LIST.map((t) => <option key={t} value={t}>{INCOME_TYPE_LABELS[t]}</option>)}
        </select>
        <input name="zona" defaultValue={filters.zone ?? ""} placeholder="Residencia" className={`${select} w-32`} aria-label="Residencia" />
        <input name="cap" type="number" min={1} max={30} defaultValue={filters.capMin ?? ""} placeholder="Cáp. mín" className={`${select} w-24`} aria-label="Cápitas mínimas" />
        <select name="fecha" defaultValue={filters.preset} className={select} aria-label="Creadas en">
          {Object.entries(BOARD_DATE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input name="q" defaultValue={filters.q ?? ""} placeholder="Buscar nombre, teléfono o nota…" className={`${select} w-56`} aria-label="Buscar" />
        {["respondio", "interesado", "nuevo", "accion"].map((k) => (qs.get(k) ? <input key={k} type="hidden" name={k} value={qs.get(k)!} /> : null))}
        <button className="h-9 rounded-md bg-teal-700 px-4 font-semibold text-white">Filtrar</button>
        <Link href="/admin/pipeline" className="h-9 px-2 leading-9 text-slate-500">Limpiar</Link>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={toggle("respondio", "yes")} className={chip(active("respondio", "yes"))}>Respondió</Link>
        <Link href={toggle("respondio", "no")} className={chip(active("respondio", "no"))}>No respondió</Link>
        <Link href={toggle("interesado", "1")} className={chip(active("interesado", "1"))}>Interesado</Link>
        <Link href={toggle("nuevo", "1")} className={chip(active("nuevo", "1"))} title="Fichas que el vendedor todavía no abrió">Solo NUEVO</Link>
        <span className="mx-1 text-xs text-slate-400">Acciones:</span>
        {Object.entries(BOARD_ACTION_FILTERS).map(([k, v]) => (
          <Link key={k} href={toggle("accion", k)} className={chip(active("accion", k))}>{v}</Link>
        ))}
      </div>

      {!isDbConfigured() ? (
        <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500">Configure DATABASE_URL para ver el tablero.</p>
      ) : (
        <PipelineBoard columns={columns} stageLabels={stageLabels} showAssignee={seeAll} />
      )}
    </div>
  );
}
