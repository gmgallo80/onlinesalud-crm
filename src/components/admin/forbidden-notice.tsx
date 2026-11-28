import Link from "next/link";
import { ShieldAlert, X } from "lucide-react";

export const FORBIDDEN_NOTICE_MESSAGE = "No tenés permisos para acceder a esta sección.";

export function isForbiddenError(error: string | string[] | undefined): boolean {
  return (Array.isArray(error) ? error[0] : error) === "forbidden";
}

/** Shown on `/admin` after `requireCapability` redirects with `?error=forbidden`. */
export function ForbiddenNotice({ dismissHref = "/admin" }: { dismissHref?: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
    >
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
      <p className="min-w-0 flex-1">{FORBIDDEN_NOTICE_MESSAGE}</p>
      <Link
        href={dismissHref}
        className="-m-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-amber-800 hover:bg-amber-100"
        aria-label="Cerrar aviso"
      >
        <X className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
