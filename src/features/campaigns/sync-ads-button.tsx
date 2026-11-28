"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw } from "lucide-react";

import { formatDateTime } from "@/lib/datetime";

type SyncProvider = "google" | "meta";

interface SyncButtonProps {
  provider: SyncProvider;
  status?: string | null;
  lastSyncAt?: string | Date | null;
  lastError?: string | null;
}

const LABELS: Record<SyncProvider, string> = {
  google: "Google Ads",
  meta: "Meta Ads",
};

const ENDPOINTS: Record<SyncProvider, string> = {
  google: "/api/integrations/google-ads/sync",
  meta: "/api/integrations/meta-ads/sync",
};

const STATUS_LABELS: Record<string, string> = {
  NOT_CONFIGURED: "No configurado",
  CONNECTED: "Conectado",
  SYNCING: "Sincronizando",
  OK: "OK",
  ERROR: "Error",
};

function formatSyncAt(value?: string | Date | null): string {
  return formatDateTime(value) || "Nunca";
}

export function SyncAdsButton({
  provider,
  status,
  lastSyncAt,
  lastError,
}: SyncButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function handleSync() {
    startTransition(async () => {
      try {
        const res = await fetch(ENDPOINTS[provider], { method: "POST" });
        const data = (await res.json()) as {
          ok?: boolean;
          status?: string;
          message?: string;
          error?: string;
        };

        if (data.status === "NOT_CONFIGURED") {
          toast.message(data.message ?? `${LABELS[provider]} no configurado`);
        } else if (data.ok || res.ok) {
          toast.success(data.message ?? `${LABELS[provider]} sincronizado`);
        } else {
          toast.error(
            data.message ?? data.error ?? `Error al sincronizar ${LABELS[provider]}`
          );
        }
        router.refresh();
      } catch {
        toast.error(`Error al sincronizar ${LABELS[provider]}`);
      }
    });
  }

  return (
    <div className="rounded-lg border border-border bg-white p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-zinc-900">{LABELS[provider]}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Última sync: {formatSyncAt(lastSyncAt)}
          </p>
        </div>
        <Badge variant="secondary">
          {STATUS_LABELS[status ?? "NOT_CONFIGURED"] ?? status ?? "—"}
        </Badge>
      </div>
      {lastError ? (
        <p className="text-xs text-red-600 line-clamp-2">{lastError}</p>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={handleSync}
        className="w-full"
      >
        <RefreshCw className={`mr-2 h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
        Sincronizar ahora
      </Button>
    </div>
  );
}
