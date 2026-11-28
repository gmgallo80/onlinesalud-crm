"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { classifyLeadCommercial } from "@/features/leads/actions";
import {
  NO_LEAD_REASON_LABELS,
  NO_LEAD_REASONS,
  type CommercialClassification,
  type NoLeadReason,
} from "@/types";

export function LeadClassificationActions({
  leadId,
  classification,
}: {
  leadId: string;
  classification: CommercialClassification;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState<NoLeadReason>("SPAM");
  const [comment, setComment] = useState("");

  if (classification === "NO_LEAD") {
    return (
      <div className="rounded-md border border-border bg-zinc-50 p-3">
        <p className="text-sm font-medium text-zinc-900">Clasificado como No Lead</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Excluido de KPIs y pipeline comerciales.
        </p>
        <Button
          type="button"
          size="sm"
          className="mt-3"
          variant="outline"
          disabled={pending}
          onClick={() => {
            startTransition(async () => {
              const result = await classifyLeadCommercial({
                leadId,
                classification: "LEAD",
              });
              if (result.ok) {
                toast.success("Restaurado como Lead");
                router.refresh();
              } else toast.error(result.error);
            });
          }}
        >
          Restaurar como Lead
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-sm font-medium text-zinc-900">Marcar como No Lead</p>
      <label className="mt-2 block text-xs text-muted-foreground">
        Motivo
        <select
          className="mt-1 w-full max-w-xs rounded-md border border-input bg-background px-2 py-1.5 text-sm text-zinc-900"
          value={reason}
          onChange={(e) => setReason(e.target.value as NoLeadReason)}
        >
          {NO_LEAD_REASONS.map((r) => (
            <option key={r} value={r}>
              {NO_LEAD_REASON_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {reason === "OTRO" && (
        <label className="mt-2 block text-xs text-muted-foreground">
          Comentario
          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className="mt-1 w-full max-w-xs rounded-md border border-input bg-background px-2 py-1.5 text-sm"
            placeholder="Opcional"
          />
        </label>
      )}
      <Button
        type="button"
        size="sm"
        className="mt-3"
        variant="outline"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const result = await classifyLeadCommercial({
              leadId,
              classification: "NO_LEAD",
              reason,
              comment: reason === "OTRO" ? comment : undefined,
            });
            if (result.ok) {
              toast.success("Marcado como No Lead");
              router.refresh();
            } else toast.error(result.error);
          });
        }}
      >
        Confirmar No Lead
      </Button>
    </div>
  );
}
