"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

import {
  DASHBOARD_PERIODS,
  DASHBOARD_PERIOD_LABELS,
  DEFAULT_DASHBOARD_PERIOD,
  parseDashboardPeriod,
  type DashboardPeriod,
} from "./period";

export function DashboardPeriodSelector({
  className,
  basePath = "/admin",
}: {
  className?: string;
  basePath?: string;
}) {
  const searchParams = useSearchParams();
  const current = parseDashboardPeriod(searchParams.get("period"));

  return (
    <div
      className={cn(
        "flex w-full flex-wrap gap-1 rounded-lg border border-border bg-white p-1 sm:w-auto",
        className
      )}
      role="group"
      aria-label="Período del panel"
    >
      {DASHBOARD_PERIODS.map((period) => {
        const active = period === current;
        const params = new URLSearchParams(searchParams.toString());
        if (period === DEFAULT_DASHBOARD_PERIOD) params.delete("period");
        else params.set("period", period);
        const href = params.size ? `${basePath}?${params.toString()}` : basePath;
        return (
          <Link
            key={period}
            href={href}
            className={cn(
              "inline-flex min-h-10 flex-1 items-center justify-center rounded-md px-3 text-xs font-medium transition-colors sm:flex-none sm:min-w-[4.5rem]",
              active
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            )}
            aria-current={active ? "page" : undefined}
          >
            {DASHBOARD_PERIOD_LABELS[period as DashboardPeriod]}
          </Link>
        );
      })}
    </div>
  );
}
