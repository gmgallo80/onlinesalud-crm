import { applyInactivityRules } from "@/services/inactivity";
import Link from "next/link";
import { Users } from "lucide-react";

import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db, isDbConfigured } from "@/db";
import {
  AssignLeadSelect,
  AssigneeBadge,
  type AssigneeOption,
} from "@/features/leads/assign-lead-select";
import { summarizeFamilyGroup } from "@/features/leads/family-group";
import { formatMoneyArs } from "@/lib/money";
import { listProvidersWithPlans } from "@/services/health-providers";
import { getStageLabels } from "@/services/stage-labels";
import { LeadsEmptyState } from "@/features/leads/leads-empty-state";
import { canAssignLead, canViewAllLeads, isAgent } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { formatDate } from "@/lib/datetime";
import { leadSourceLabel } from "@/lib/lead-source";
import { logger } from "@/lib/logger";
import { getDefaultOrganizationId } from "@/lib/org";
import { displayName, displayPhone } from "@/lib/utils";
import {
  hasActiveLeadsFilters,
  listLeadsForViewer,
  type LeadsListRow,
} from "@/services/leads-list";
import { listAssignableUsers } from "@/services/ownership";
import { LEAD_STAGE_LABELS, type LeadStage } from "@/types";

interface LeadsPageProps {
  searchParams: Promise<{
    estado?: string;
    prepaga?: string;
    fuente?: string;
    responsable?: string;
  }>;
}

export default async function LeadsPage({ searchParams }: LeadsPageProps) {
  const session = await requireAuth();
  const params = await searchParams;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const managerView = canViewAllLeads(session.role);
  const canAssign = canAssignLead(session.role);
  const filtersActive = hasActiveLeadsFilters(params, session.role);

  let assignable: AssigneeOption[] = [];
  let rows: LeadsListRow[] = [];
  let providers: { id: string; name: string }[] = [];
  let stageLabels: Record<LeadStage, string> = LEAD_STAGE_LABELS;
  let loadFailed = false;

  if (isDbConfigured()) {
    try {
      await applyInactivityRules(db, orgId).catch(() => undefined);
      if (canAssign) {
        assignable = await listAssignableUsers(db, orgId);
      }
      [providers, stageLabels] = await Promise.all([
        listProvidersWithPlans(db, orgId),
        getStageLabels(db, orgId),
      ]);
      rows = await listLeadsForViewer(db, {
        orgId,
        role: session.role,
        dbUserId,
        filters: params,
      });
    } catch (err) {
      loadFailed = true;
      logger.error("leads.list_failed", {
        role: session.role,
        error: err instanceof Error ? err.message.slice(0, 200) : "unknown",
      });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAgent(session.role) ? "Mis oportunidades" : "Oportunidades"}
        actions={canAssign ? <Link href="/admin/leads/new" className="rounded-md bg-primary text-primary-foreground px-4 py-2">Nueva oportunidad</Link> : undefined}
        description={
          isAgent(session.role)
            ? "Cada necesidad comercial, con su seguimiento y próximo paso."
            : "Cada consulta de plan de salud, desde el primer contacto hasta el alta."
        }
      />

      <form className="flex flex-col gap-3 rounded-lg border border-border bg-white p-4 sm:flex-row sm:flex-wrap">
        <div className="min-w-0 flex-1 sm:min-w-[8rem] sm:flex-none">
          <label htmlFor="estado" className="text-xs font-medium text-muted-foreground">
            Estado
          </label>
          <select
            id="estado"
            name="estado"
            defaultValue={params.estado ?? "all"}
            className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
          >
            <option value="all">Todos</option>
            {Object.entries(stageLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 flex-1 sm:min-w-[8rem] sm:flex-none">
          <label htmlFor="prepaga" className="text-xs font-medium text-muted-foreground">
            Prepaga cotizada
          </label>
          <select
            id="prepaga"
            name="prepaga"
            defaultValue={params.prepaga ?? "all"}
            className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
          >
            <option value="all">Todas</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 flex-1 sm:min-w-[10rem] sm:flex-none">
          <label htmlFor="fuente" className="text-xs font-medium text-muted-foreground">
            Fuente
          </label>
          <input
            id="fuente"
            name="fuente"
            type="text"
            defaultValue={params.fuente ?? ""}
            placeholder="whatsapp, quote_form…"
            className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
          />
        </div>
        {managerView && (
          <div className="min-w-0 flex-1 sm:min-w-[10rem] sm:flex-none">
            <label
              htmlFor="responsable"
              className="text-xs font-medium text-muted-foreground"
            >
              Responsable
            </label>
            <select
              id="responsable"
              name="responsable"
              defaultValue={params.responsable ?? "all"}
              className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:py-1.5 sm:text-sm"
            >
              <option value="all">Todos</option>
              <option value="unassigned">Sin asignar</option>
              {assignable.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            type="submit"
            className="min-h-11 w-full rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-zinc-800 sm:w-auto sm:min-h-0 sm:py-1.5"
          >
            Filtrar
          </button>
          {filtersActive ? (
            <Link
              href="/admin/leads"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm hover:bg-accent sm:w-auto sm:min-h-0 sm:py-1.5"
            >
              Limpiar
            </Link>
          ) : null}
        </div>
      </form>

      {loadFailed ? (
        <EmptyState
          icon={Users}
          title="No pudimos cargar los leads"
          description="Recargá la página. Si el problema sigue, avisá al administrador."
        />
      ) : rows.length === 0 ? (
        <LeadsEmptyState
          filtersActive={filtersActive}
          agent={isAgent(session.role)}
          dbConfigured={isDbConfigured()}
        />
      ) : (
        <>
          {/* Mobile cards */}
          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <li
                key={row.id}
                className="rounded-lg border border-border bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-900">
                      {displayName(row.firstName, row.lastName)}
                    </p>
                    <a
                      href={`tel:${row.phone}`}
                      className="mt-0.5 block text-sm text-muted-foreground"
                    >
                      {displayPhone(row.phone)}
                    </a>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant="secondary">
                      {stageLabels[row.stage]}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Origen</dt>
                    <dd className="truncate">{leadSourceLabel(row.source)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Fecha</dt>
                    <dd>{formatDate(row.createdAt)}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Cobertura</dt>
                    <dd>
                      {summarizeFamilyGroup(row.familyGroup ?? []) || "Grupo sin cargar"}
                      {row.quotedProvider ? (
                        <p className="text-xs text-muted-foreground">
                          {[row.quotedProvider, row.quotedPlan, row.quotedAmount ? formatMoneyArs(row.quotedAmount) : null].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                    </dd>
                  </div>
                  {managerView ? (
                    <div className="col-span-2">
                      <dt className="text-xs text-muted-foreground">Vendedor</dt>
                      <dd className="mt-1">
                        {canAssign ? (
                          <AssignLeadSelect
                            leadId={row.id}
                            currentAssigneeId={row.assignedToId}
                            options={assignable}
                            compact
                          />
                        ) : (
                          <AssigneeBadge
                            name={row.assigneeName}
                            unassigned={!row.assignedToId}
                          />
                        )}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <Link
                  href={`/admin/leads/${row.id}`}
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input bg-background text-sm font-medium hover:bg-accent"
                >
                  Ver lead
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-border bg-white md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contacto</TableHead>
                  <TableHead>Grupo / zona</TableHead>
                  <TableHead>Cotización</TableHead>
                  <TableHead>Fuente</TableHead>
                  <TableHead>Estado</TableHead>
                  {managerView && <TableHead>Vendedor</TableHead>}
                  <TableHead>Fecha</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/admin/leads/${row.id}`}
                        className="font-medium hover:underline"
                      >
                        {displayName(row.firstName, row.lastName)}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {displayPhone(row.phone)}
                      </p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {summarizeFamilyGroup(row.familyGroup ?? []) || "—"}
                      <p className="text-xs text-muted-foreground">{row.zone ?? "—"}</p>
                    </TableCell>
                    <TableCell className="text-sm">
                      {row.quotedProvider ? (
                        <>
                          {row.quotedProvider}
                          <p className="text-xs text-muted-foreground">
                            {[row.quotedPlan, row.quotedAmount ? formatMoneyArs(row.quotedAmount) : null].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {leadSourceLabel(row.source)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {stageLabels[row.stage]}
                      </Badge>
                    </TableCell>
                    {managerView && (
                      <TableCell>
                        {canAssign ? (
                          <AssignLeadSelect
                            leadId={row.id}
                            currentAssigneeId={row.assignedToId}
                            options={assignable}
                            compact
                          />
                        ) : (
                          <AssigneeBadge
                            name={row.assigneeName}
                            unassigned={!row.assignedToId}
                          />
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-sm text-muted-foreground">
                      {formatDate(row.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
