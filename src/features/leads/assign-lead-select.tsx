"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { assignLeadAction } from "@/features/leads/assign-actions";
import { cn } from "@/lib/utils";

export interface AssigneeOption {
  id: string;
  fullName: string;
}

interface AssignLeadSelectProps {
  leadId: string;
  currentAssigneeId: string | null;
  options: AssigneeOption[];
  className?: string;
  /** Compact for table rows */
  compact?: boolean;
}

/**
 * Autosave: each change is persisted immediately (no "Guardar" button).
 * The select shows the new value while saving and falls back to the server
 * value if the save fails; changes are ignored while one is in flight.
 */
export function AssignLeadSelect({
  leadId,
  currentAssigneeId,
  options,
  className,
  compact,
}: AssignLeadSelectProps) {
  const [pending, startTransition] = useTransition();
  const [shownAssigneeId, setShownAssigneeId] = useOptimistic(currentAssigneeId);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const inFlight = useRef(false);

  function onChange(value: string) {
    const assigneeUserId = value === "" || value === "unassigned" ? null : value;
    if (inFlight.current || assigneeUserId === shownAssigneeId) return;
    inFlight.current = true;
    setError(null);
    setSaved(false);
    const label = assigneeUserId
      ? (options.find((o) => o.id === assigneeUserId)?.fullName ?? "")
      : "Sin asignar";
    startTransition(async () => {
      setShownAssigneeId(assigneeUserId);
      try {
        // The action revalidates this page; the refreshed props arrive in the
        // same response, so no client refresh is needed.
        const result = await assignLeadAction({ leadId, assigneeUserId });
        if (!result.ok) {
          const message = result.error ?? "No pudimos actualizar el responsable.";
          setError(message);
          toast.error(message);
          return;
        }
        setSaved(true);
        toast.success(label ? `Responsable actualizado: ${label}` : "Responsable actualizado");
      } catch {
        const message = "No pudimos actualizar el responsable. Intentá nuevamente.";
        setError(message);
        toast.error(message);
      } finally {
        inFlight.current = false;
      }
    });
  }

  return (
    <div className={cn("min-w-0 w-full", compact && "min-w-[140px]", className)}>
      <select
        value={shownAssigneeId ?? "unassigned"}
        onChange={(e) => onChange(e.target.value)}
        disabled={pending}
        aria-busy={pending}
        className={cn(
          "w-full rounded-md border border-input bg-background text-base md:text-sm",
          compact ? "min-h-9 px-2 py-1" : "min-h-11 px-3 py-2 md:min-h-9 md:py-1.5",
          !shownAssigneeId && "border-amber-300 bg-amber-50 text-amber-900"
        )}
        aria-label="Responsable comercial"
      >
        <option value="unassigned">Sin asignar</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.fullName}
          </option>
        ))}
      </select>
      <p
        role="status"
        aria-live="polite"
        className={cn("text-xs text-muted-foreground", (pending || saved) && "mt-1")}
      >
        {pending ? "Guardando…" : saved ? "Responsable actualizado" : ""}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function AssigneeBadge({
  name,
  unassigned,
}: {
  name: string | null;
  unassigned?: boolean;
}) {
  if (unassigned || !name) {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
        Sin asignar
      </span>
    );
  }

  const initials = name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="flex size-6 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-medium text-zinc-700">
        {initials}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}
