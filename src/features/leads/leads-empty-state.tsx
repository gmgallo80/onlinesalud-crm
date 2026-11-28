import { Users } from "lucide-react";

import { EmptyState } from "@/components/admin/empty-state";

export const LEADS_NO_MATCH_MESSAGE =
  "No hay oportunidades que coincidan con los filtros seleccionados.";

export function LeadsEmptyState({
  filtersActive,
  agent,
  dbConfigured,
}: {
  filtersActive: boolean;
  agent: boolean;
  dbConfigured: boolean;
}) {
  if (!dbConfigured) {
    return (
      <EmptyState
        icon={Users}
        title="Sin leads"
        description="Configure DATABASE_URL para ver leads reales."
      />
    );
  }

  if (filtersActive) {
    return (
      <EmptyState
        icon={Users}
        title="Sin resultados"
        description={LEADS_NO_MATCH_MESSAGE}
        actionLabel="Limpiar filtros"
        actionHref="/admin/leads"
      />
    );
  }

  return (
    <EmptyState
      icon={Users}
      title="Sin leads"
      description={
        agent
          ? "Todavía no tenés oportunidades asignadas."
          : "Todavía no hay oportunidades registradas."
      }
    />
  );
}
