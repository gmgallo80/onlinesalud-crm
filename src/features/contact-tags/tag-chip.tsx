import { cn } from "@/lib/utils";

import { tagChipClass } from "./colors";

export function TagChip({ name, color, title, className }: { name: string; color: string | null; title?: string; className?: string }) {
  return (
    <span title={title} className={cn("inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-medium", tagChipClass(color), className)}>
      {name}
    </span>
  );
}
