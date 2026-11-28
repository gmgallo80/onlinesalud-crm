"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { changeStage } from "@/features/leads/actions";
import { cn } from "@/lib/utils";
import {
  LOST_REASON_LABELS,
  PIPELINE_STAGES,
  type LeadStage,
  type LostReason,
} from "@/types";

const LOST_REASONS = Object.keys(LOST_REASON_LABELS) as LostReason[];

function todayKey(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Stage selector. LOST asks for the reason (required) and WON for the
 * fecha de alta before saving; other stages save immediately.
 */
export function StageChangeControl({
  leadId,
  stage,
  stageLabels,
  compact = false,
  onMoved,
}: {
  leadId: string;
  stage: LeadStage;
  stageLabels: Record<LeadStage, string>;
  compact?: boolean;
  onMoved?: (toStage: LeadStage) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<LeadStage | null>(null);
  const [lostReason, setLostReason] = useState<LostReason>("NO_RESPONSE");
  const [lostComment, setLostComment] = useState("");
  const [enrollmentDate, setEnrollmentDate] = useState(todayKey());

  function submit(toStage: LeadStage) {
    startTransition(async () => {
      const result = await changeStage({
        leadId,
        toStage,
        ...(toStage === "LOST" ? { lostReason, lostComment: lostComment.trim() || undefined } : {}),
        ...(toStage === "WON" ? { enrollmentDate } : {}),
      });
      if (result.ok) {
        toast.success(`Etapa: ${stageLabels[toStage]}`);
        setTarget(null);
        onMoved?.(toStage);
        router.refresh();
      } else {
        toast.error(result.error ?? "No se pudo cambiar la etapa");
      }
    });
  }

  function choose(next: LeadStage) {
    if (next === stage) return;
    if (next === "LOST" || next === "WON") setTarget(next);
    else submit(next);
  }

  return (
    <div className="space-y-2">
      <select
        className={cn(
          "w-full rounded-md border border-input bg-background",
          compact ? "min-h-10 px-2 py-1.5 text-sm sm:min-h-0 sm:w-auto sm:px-1.5 sm:py-0.5 sm:text-xs" : "h-10 px-3 text-sm"
        )}
        value={target ?? stage}
        disabled={pending}
        onChange={(e) => choose(e.target.value as LeadStage)}
        aria-label="Cambiar etapa"
      >
        {PIPELINE_STAGES.map((s) => (
          <option key={s} value={s}>
            {compact && s !== stage ? "→ " : ""}
            {stageLabels[s]}
          </option>
        ))}
      </select>

      {target === "LOST" ? (
        <div className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-2 text-sm">
          <label className="block text-xs font-medium text-zinc-700">
            Motivo de pérdida
            <select
              className="mt-1 h-9 w-full rounded-md border border-input bg-white px-2 text-sm"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value as LostReason)}
            >
              {LOST_REASONS.map((r) => (
                <option key={r} value={r}>
                  {LOST_REASON_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <textarea
            className="w-full rounded-md border border-input bg-white px-2 py-1 text-sm"
            rows={2}
            maxLength={500}
            placeholder="Comentario (opcional)"
            value={lostComment}
            onChange={(e) => setLostComment(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={() => submit("LOST")}>
              Marcar perdido
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setTarget(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}

      {target === "WON" ? (
        <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-sm">
          <label className="block text-xs font-medium text-emerald-900">
            Fecha de alta en la prepaga
            <input
              type="date"
              className="mt-1 h-9 w-full rounded-md border border-input bg-white px-2 text-sm"
              value={enrollmentDate}
              onChange={(e) => setEnrollmentDate(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button size="sm" disabled={pending || !enrollmentDate} onClick={() => submit("WON")}>
              Confirmar alta
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setTarget(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
