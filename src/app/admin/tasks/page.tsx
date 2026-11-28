import { and, desc, eq } from "drizzle-orm";
import { CheckSquare } from "lucide-react";

import { EmptyState } from "@/components/admin/empty-state";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db, isDbConfigured } from "@/db";
import { contacts, leads } from "@/db/schema";
import { NewTaskButton } from "@/features/tasks/create-task-dialog";
import { TaskListCards } from "@/features/tasks/task-list";
import {
  canAssignTaskToOthers,
  canViewAllLeads,
  isAgent,
} from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { displayName } from "@/lib/utils";
import { listAssignableUsers } from "@/services/ownership";
import {
  listTasks,
  type TaskBucket,
  type TaskListItem,
} from "@/services/tasks";
import type { TaskStatus, TaskType } from "@/types";
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS } from "@/types";

interface TasksPageProps {
  searchParams: Promise<{
    vista?: string;
    responsable?: string;
    tipo?: string;
    estado?: string;
  }>;
}

function parseBucket(vista?: string): TaskBucket {
  if (vista === "vencidas") return "overdue";
  if (vista === "hoy") return "today";
  if (vista === "proximas") return "upcoming";
  if (vista === "completadas") return "completed";
  if (vista === "todas") return "all";
  return "all";
}

export default async function TasksPage({ searchParams }: TasksPageProps) {
  const session = await requireAuth();
  const params = await searchParams;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const managerView = canViewAllLeads(session.role);
  const canChooseAssignee = canAssignTaskToOthers(session.role);

  const bucket = parseBucket(params.vista);
  const showBuckets = !params.vista || params.vista === "resumen";

  let overdue: TaskListItem[] = [];
  let today: TaskListItem[] = [];
  let upcoming: TaskListItem[] = [];
  let completed: TaskListItem[] = [];
  let filtered: TaskListItem[] = [];
  let leadOptions: Array<{ id: string; label: string }> = [];
  let assignees: Array<{ id: string; fullName: string }> = [];

  if (isDbConfigured()) {
    try {
      assignees = await listAssignableUsers(db, orgId);
      if (!canChooseAssignee && dbUserId) {
        assignees = assignees.filter((a) => a.id === dbUserId);
        if (assignees.length === 0) {
          assignees = [{ id: dbUserId, fullName: session.fullName }];
        }
      }

      const leadConditions = [eq(leads.organizationId, orgId)];
      if (!managerView && dbUserId) {
        leadConditions.push(eq(leads.assignedToId, dbUserId));
      }

      const leadRows = await db
        .select({
          id: leads.id,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
          neighborhood: leads.zone,
        })
        .from(leads)
        .innerJoin(contacts, eq(leads.contactId, contacts.id))
        .where(and(...leadConditions))
        .orderBy(desc(leads.createdAt))
        .limit(200);

      leadOptions = leadRows.map((r) => ({
        id: r.id,
        label: `${displayName(r.firstName, r.lastName)}${
          r.neighborhood ? ` · ${r.neighborhood}` : ""
        }`,
      }));

      if (showBuckets) {
        [overdue, today, upcoming, completed] = await Promise.all([
          listTasks(db, {
            orgId,
            session,
            dbUserId,
            bucket: "overdue",
            limit: 30,
          }),
          listTasks(db, {
            orgId,
            session,
            dbUserId,
            bucket: "today",
            limit: 30,
          }),
          listTasks(db, {
            orgId,
            session,
            dbUserId,
            bucket: "upcoming",
            limit: 30,
          }),
          listTasks(db, {
            orgId,
            session,
            dbUserId,
            bucket: "completed",
            limit: 20,
          }),
        ]);
      } else {
        filtered = await listTasks(db, {
          orgId,
          session,
          dbUserId,
          bucket,
          assigneeId: params.responsable,
          type:
            params.tipo && params.tipo !== "all"
              ? (params.tipo as TaskType)
              : null,
          status:
            params.estado && params.estado !== "all"
              ? (params.estado as TaskStatus)
              : null,
          limit: 100,
        });
      }
    } catch {
      overdue = [];
      today = [];
      upcoming = [];
      completed = [];
      filtered = [];
    }
  }

  const totalSummary =
    overdue.length + today.length + upcoming.length + completed.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAgent(session.role) ? "Mis Tareas" : "Tareas"}
        description={
          isAgent(session.role)
            ? "Tus seguimientos pendientes y completados."
            : "Seguimiento comercial del equipo."
        }
        actions={
          <NewTaskButton
            leads={leadOptions}
            assignees={assignees}
            fixedAssigneeId={canChooseAssignee ? null : dbUserId}
            canChooseAssignee={canChooseAssignee}
            label="Nueva tarea"
          />
        }
      />

      {managerView && (
        <form className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-white p-4 sm:grid-cols-2 lg:flex lg:flex-wrap">
          <FilterSelect
            id="vista"
            label="Vista"
            defaultValue={params.vista ?? "resumen"}
            options={[
              { value: "resumen", label: "Resumen" },
              { value: "todas", label: "Todas" },
              { value: "vencidas", label: "Vencidas" },
              { value: "hoy", label: "Hoy" },
              { value: "proximas", label: "Próximas" },
              { value: "completadas", label: "Completadas" },
            ]}
          />
          <FilterSelect
            id="responsable"
            label="Responsable"
            defaultValue={params.responsable ?? "all"}
            options={[
              { value: "all", label: "Todos" },
              ...assignees.map((a) => ({ value: a.id, label: a.fullName })),
            ]}
          />
          <FilterSelect
            id="tipo"
            label="Tipo"
            defaultValue={params.tipo ?? "all"}
            options={[
              { value: "all", label: "Todos" },
              ...Object.entries(TASK_TYPE_LABELS).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <FilterSelect
            id="estado"
            label="Estado"
            defaultValue={params.estado ?? "all"}
            options={[
              { value: "all", label: "Todos" },
              ...Object.entries(TASK_STATUS_LABELS).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
          />
          <div className="flex items-end sm:col-span-2 lg:col-span-1">
            <button
              type="submit"
              className="min-h-11 w-full rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-zinc-800 sm:w-auto sm:min-h-0 sm:py-1.5"
            >
              Filtrar
            </button>
          </div>
        </form>
      )}

      {!managerView && (
        <div className="flex flex-wrap gap-2 text-sm">
          {[
            { href: "/admin/tasks", label: "Resumen" },
            { href: "/admin/tasks?vista=vencidas", label: "Vencidas" },
            { href: "/admin/tasks?vista=hoy", label: "Hoy" },
            { href: "/admin/tasks?vista=proximas", label: "Próximas" },
            { href: "/admin/tasks?vista=completadas", label: "Completadas" },
          ].map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="rounded-md border border-border bg-white px-3 py-1.5 hover:bg-zinc-50"
            >
              {l.label}
            </a>
          ))}
        </div>
      )}

      {!isDbConfigured() ? (
        <EmptyState
          icon={CheckSquare}
          title="Base de datos no configurada"
          description="Configure DATABASE_URL para gestionar tareas."
        />
      ) : showBuckets ? (
        totalSummary === 0 && leadOptions.length === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title="Sin tareas"
            description="Creá la primera con el botón Nueva tarea."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base text-red-700">
                  Vencidas ({overdue.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <TaskListCards items={overdue} showAssignee={managerView} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base text-emerald-700">
                  Hoy ({today.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <TaskListCards items={today} showAssignee={managerView} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Próximas ({upcoming.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <TaskListCards items={upcoming} showAssignee={managerView} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Completadas ({completed.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <TaskListCards items={completed} showAssignee={managerView} />
              </CardContent>
            </Card>
          </div>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Resultados ({filtered.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <TaskListCards items={filtered} showAssignee={managerView} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function FilterSelect({
  id,
  label,
  defaultValue,
  options,
}: {
  id: string;
  label: string;
  defaultValue: string;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        name={id}
        defaultValue={defaultValue}
        className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-0 sm:w-auto sm:py-1.5 sm:text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
