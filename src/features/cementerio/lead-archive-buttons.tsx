"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { archiveLeadAction, reactivateLeadAction } from "./actions";

export function ReactivateButton({ leadId, className }: { leadId: string; className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className ?? "rounded-md border border-teal-200 bg-white px-3 py-1.5 text-sm font-medium text-teal-800 hover:bg-teal-50"}
      onClick={() =>
        startTransition(async () => {
          const r = await reactivateLeadAction(leadId);
          if (r.ok) {
            toast.success("Reactivada: volvió a 1ª gestión");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      {pending ? "Reactivando…" : "↩ Reactivar"}
    </button>
  );
}

export function ArchiveButton({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onBlur={() => setArmed(false)}
      className={armed ? "rounded-md bg-slate-800 px-3 py-1.5 text-sm font-semibold text-white" : "rounded-md border px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"}
      onClick={() => {
        if (!armed) return setArmed(true);
        startTransition(async () => {
          const r = await archiveLeadAction(leadId);
          if (r.ok) {
            toast.success("Enviada al cementerio");
            router.refresh();
          } else toast.error(r.error);
          setArmed(false);
        });
      }}
    >
      {pending ? "Archivando…" : armed ? "¿Seguro? Mandar al cementerio" : "Mandar al cementerio"}
    </button>
  );
}
