"use client";

import { useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StageChangeControl } from "@/features/leads/stage-change-control";
import { formatMoneyArs } from "@/lib/money";
import { cn, displayName } from "@/lib/utils";
import { SCORE_BAND_LABELS, type LeadStage } from "@/types";

export interface PipelineLeadCard {
  id: string;
  stage: LeadStage;
  score: number;
  scoreBand: keyof typeof SCORE_BAND_LABELS;
  firstName: string | null;
  lastName: string | null;
  /** "Titular 42 · Cónyuge 40" */
  familySummary: string | null;
  capitas: number;
  zone: string | null;
  provider: string | null;
  plan: string | null;
  quotedAmount: string | null;
  assigneeName: string | null;
  /** ISO */
  createdAt: string;
  isNew: boolean;
  responded: boolean;
  interested: boolean;
  quotedWithoutPlan: boolean;
  actionState: "overdue" | "today" | "next" | "none";
  /** ISO */
  nextActionAt: string | null;
}

export type PipelineColumn = { key: string; label: string; hint?: string; cards: PipelineLeadCard[] };

interface PipelineBoardProps {
  columns: PipelineColumn[];
  stageLabels: Record<LeadStage, string>;
  showAssignee?: boolean;
}

const ACTION_STYLES: Record<PipelineLeadCard["actionState"], { label: string; cls: string }> = {
  overdue: { label: "⚠ En retraso", cls: "text-red-700" },
  today: { label: "📅 Hoy", cls: "text-amber-700" },
  next: { label: "➡ Próxima", cls: "text-sky-700" },
  none: { label: "○ Sin acción", cls: "text-slate-400" },
};

function shortDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function LeadCard({
  lead,
  stageLabels,
  showAssignee,
  onMoved,
}: {
  lead: PipelineLeadCard;
  stageLabels: Record<LeadStage, string>;
  showAssignee?: boolean;
  onMoved: (toStage: LeadStage) => void;
}) {
  const action = ACTION_STYLES[lead.actionState];
  return (
    <div className={cn("rounded-md border bg-white p-3 shadow-sm", lead.isNew ? "border-teal-300" : "border-border")}>
      <div className="flex flex-wrap items-center gap-1">
        {lead.isNew ? <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NUEVO</span> : null}
        {lead.quotedWithoutPlan ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title="Cotizado sin plan registrado">⚠ SIN PLAN</span> : null}
        {lead.capitas > 1 ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700" title="Cápitas">⚖ {lead.capitas}</span> : null}
        {lead.responded ? <span className="text-[10px] font-semibold text-emerald-700" title="Respondió">✓ Resp.</span> : null}
        {lead.interested ? <span className="text-[10px] font-semibold text-violet-700" title="Interesado">★ Int.</span> : null}
      </div>
      <div className="mt-1 flex items-start justify-between gap-2">
        <Link href={`/admin/leads/${lead.id}`} className="min-w-0 break-words font-medium text-zinc-900 hover:underline">
          {displayName(lead.firstName, lead.lastName)}
        </Link>
        <Badge variant="outline" className="shrink-0 whitespace-nowrap text-xs">
          {SCORE_BAND_LABELS[lead.scoreBand]} · {lead.score}
        </Badge>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        🕐 {shortDate(lead.createdAt)}
        {lead.zone ? ` · 📍 ${lead.zone}` : ""}
      </p>
      {lead.familySummary ? <p className="mt-0.5 text-xs text-muted-foreground">{lead.familySummary}</p> : null}
      {lead.provider ? (
        <p className="mt-0.5 text-xs font-medium text-brand">
          {[lead.provider, lead.plan, lead.quotedAmount ? formatMoneyArs(lead.quotedAmount) : null].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {showAssignee ? <p className="mt-0.5 text-xs text-muted-foreground">👤 {lead.assigneeName ?? "Sin vendedor"}</p> : null}
      <p className={cn("mt-0.5 text-xs font-medium", action.cls)}>
        {action.label}
        {lead.nextActionAt && lead.actionState !== "none" ? ` · ${shortDate(lead.nextActionAt)}` : ""}
      </p>
      <div className="mt-3">
        <StageChangeControl leadId={lead.id} stage={lead.stage} stageLabels={stageLabels} compact onMoved={onMoved} />
      </div>
    </div>
  );
}

export function PipelineBoard({ columns, stageLabels, showAssignee }: PipelineBoardProps) {
  const [mobileStage, setMobileStage] = useState<string>(columns[0]?.key ?? "NEW");

  function moved(toStage: LeadStage) {
    if (columns.some((c) => c.key === toStage)) setMobileStage(toStage);
  }

  const mobileColumn = columns.find((c) => c.key === mobileStage) ?? columns[0];
  const mobileCards = mobileColumn?.cards ?? [];

  return (
    <div>
      {/* Mobile: stage selector + single list */}
      <div className="space-y-3 lg:hidden">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {columns.map((col) => {
            const active = col.key === mobileStage;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => setMobileStage(col.key)}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium transition-colors",
                  active ? "border-brand bg-brand text-white" : "border-border bg-white text-zinc-700"
                )}
              >
                {col.label}
                <span className={cn("rounded-full px-1.5 py-0.5 text-xs", active ? "bg-white/20" : "bg-zinc-100 text-zinc-600")}>
                  {col.cards.length}
                </span>
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-border bg-zinc-100/80">
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <h3 className="text-sm font-semibold text-zinc-900">{mobileColumn?.label}</h3>
            <Badge variant="secondary">{mobileCards.length}</Badge>
          </div>
          <div className="max-h-[min(70dvh,32rem)] space-y-2 overflow-y-auto p-2">
            {mobileCards.length === 0 ? (
              <p className="px-2 py-8 text-center text-sm text-muted-foreground">Sin oportunidades en esta etapa</p>
            ) : (
              mobileCards.slice(0, 200).map((lead) => (
                <LeadCard key={lead.id} lead={lead} stageLabels={stageLabels} showAssignee={showAssignee} onMoved={moved} />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Desktop: horizontal board */}
      <div className="hidden gap-4 overflow-x-auto pb-4 lg:flex">
        {columns.map((col) => (
          <div key={col.key} className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-zinc-100/80">
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5" title={col.hint}>
              <h3 className="text-sm font-semibold text-zinc-900">{col.label}</h3>
              <Badge variant="secondary">{col.cards.length}</Badge>
            </div>
            <ScrollArea className="h-[calc(100vh-20rem)]">
              <div className="space-y-2 p-2">
                {col.cards.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-muted-foreground">Sin oportunidades</p>
                ) : (
                  col.cards.slice(0, 200).map((lead) => (
                    <LeadCard key={lead.id} lead={lead} stageLabels={stageLabels} showAssignee={showAssignee} onMoved={() => undefined} />
                  ))
                )}
                {col.cards.length > 200 ? <p className="px-2 py-2 text-center text-xs text-muted-foreground">Mostrando 200 de {col.cards.length}. Usá los filtros.</p> : null}
              </div>
            </ScrollArea>
          </div>
        ))}
      </div>
    </div>
  );
}
