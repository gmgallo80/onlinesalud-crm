"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

type Action = (fd: FormData) => Promise<{ ok: true } | { ok: false; error: string }>;

/** Small form wrapper: runs a server action, toasts and refreshes. */
export function ActionForm({
  action,
  children,
  submitLabel = "Guardar",
  success = "Guardado",
  resetOnSuccess = false,
  className,
}: {
  action: Action;
  children: React.ReactNode;
  submitLabel?: string;
  success?: string;
  resetOnSuccess?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        startTransition(async () => {
          const r = await action(fd);
          if (r.ok) {
            toast.success(success);
            if (resetOnSuccess) form.reset();
            router.refresh();
          } else toast.error(r.error);
        });
      }}
    >
      {children}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Guardando…" : submitLabel}
      </Button>
    </form>
  );
}
