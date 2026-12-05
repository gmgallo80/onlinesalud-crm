"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/** Two-step delete (no browser confirm dialog). */
export function DeleteButton({
  action,
  id,
  label = "Borrar",
  confirmLabel = "¿Seguro? Borrar",
}: {
  action: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  id: string;
  label?: string;
  confirmLabel?: string;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (!armed) return setArmed(true);
        startTransition(async () => {
          const r = await action(id);
          if (r.ok) {
            toast.success("Borrado");
            router.refresh();
          } else toast.error(r.error);
          setArmed(false);
        });
      }}
      className={armed ? "rounded-md bg-red-600 px-2 py-1 text-xs font-semibold text-white" : "rounded-md px-2 py-1 text-xs text-red-700 hover:bg-red-50"}
    >
      {pending ? "Borrando…" : armed ? confirmLabel : label}
    </button>
  );
}
