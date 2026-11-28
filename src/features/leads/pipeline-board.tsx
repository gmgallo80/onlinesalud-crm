"use client";

import { useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StageChangeControl } from "@/features/leads/stage-change-control";
import { cn, displayName } from "@/lib/utils";
import {
  ACTIVE_PIPELINE_STAGES,
  SCORE_BAND_LABELS,
  type LeadStage,
} from "@/types";

export interface PipelineLeadCard {
  id: string;
  stage: LeadStage;
  score: number;
  scoreBand: keyof typeof SCORE_BAND_LABELS;
  firstName: string | null;
  lastName: string | null;
  /** "Titular 42 · Cónyuge 40" */
  familySummary: string | null;
  zone: string | null;
  /** "Medifé · Plata · $ 180.000" */
  quoteLabel: string | null;
  assigneeName: string | null;
}

interface PipelineBoardProps {
  leadsByStage: Record<LeadStage, PipelineLeadCard[]>;
  stageLabels: Record<LeadStage, string>;
  showAssignee?: boolean;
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
  return (
    <div className="rounded-md border border-border bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/admin/leads/${lead.id}`} className="min-w-0 break-words font-medium text-zinc-900 hover:underline">
          {displayName(lead.firstName, lead.lastName)}
        </Link>
        <Badge variant="outline" className="shrink-0 whitespace-nowrap text-xs">
          {SCORE_BAND_LABELS[lead.scoreBand]} · {lead.score}
        </Badge>
      </div>
      {lead.familySummary || lead.zone ? (
        <p className="mt-0.5 text-xs text-muted-foreground">
          {[lead.familySummary, lead.zone].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {lead.quoteLabel ? <p className="mt-0.5 text-xs font-medium text-brand">{lead.quoteLabel}</p> : null}
      {showAssignee ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{lead.assigneeName ?? "Sin vendedor"}</p>
      ) : null}
      <div className="mt-3">
        <StageChangeControl leadId={lead.id} stage={lead.stage} stageLabels={stageLabels} compact onMoved={onMoved} />
      </div>
    </div>
  );
}

export function PipelineBoard({ leadsByStage, stageLabels, showAssignee }: PipelineBoardProps) {
  const [mobileStage, setMobileStage] = useState<LeadStage>(ACTIVE_PIPELINE_STAGES[0]!);

  function moved(toStage: LeadStage) {
    if (ACTIVE_PIPELINE_STAGES.includes(toStage)) setMobileStage(toStage);
  }

  const mobileCards = leadsByStage[mobileStage] ?? [];

  return (
    <div>
      {/* Mobile: stage selector + single list */}
      <div className="space-y-3 lg:hidden">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {ACTIVE_PIPELINE_STAGES.map((stage) => {
            const count = (leadsByStage[stage] ?? []).length;
            const active = stage === mobileStage;
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setMobileStage(stage)}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium transition-colors",
                  active ? "border-brand bg-brand text-white" : "border-border bg-white text-zinc-700"
                )}
              >
                {stageLabels[stage]}
                <span className={cn("rounded-full px-1.5 py-0.5 text-xs", active ? "bg-white/20" : "bg-zinc-100 text-zinc-600")}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-border bg-zinc-100/80">
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <h3 className="text-sm font-semibold text-zinc-900">{stageLabels[mobileStage]}</h3>
            <Badge variant="secondary">{mobileCards.length}</Badge>
          </div>
          <div className="max-h-[min(70dvh,32rem)] space-y-2 overflow-y-auto p-2">
            {mobileCards.length === 0 ? (
              <p className="px-2 py-8 text-center text-sm text-muted-foreground">Sin oportunidades en esta etapa</p>
            ) : (
              mobileCards.map((lead) => (
                <LeadCard key={lead.id} lead={lead} stageLabels={stageLabels} showAssignee={showAssignee} onMoved={moved} />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Desktop: horizontal board */}
      <div className="hidden gap-4 overflow-x-auto pb-4 lg:flex">
        {ACTIVE_PIPELINE_STAGES.map((stage) => {
          const cards = leadsByStage[stage] ?? [];
          return (
            <div key={stage} className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-zinc-100/80">
              <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                <h3 className="text-sm font-semibold text-zinc-900">{stageLabels[stage]}</h3>
                <Badge variant="secondary">{cards.length}</Badge>
              </div>
              <ScrollArea className="h-[calc(100vh-16rem)]">
                <div className="space-y-2 p-2">
                  {cards.length === 0 ? (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">Sin oportunidades</p>
                  ) : (
                    cards.map((lead) => (
                      <LeadCard key={lead.id} lead={lead} stageLabels={stageLabels} showAssignee={showAssignee} onMoved={() => undefined} />
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>
          );
        })}
      </div>
    </div>
  );
}
