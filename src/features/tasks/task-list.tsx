"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  cancelTaskAction,
  completeTaskAction,
} from "@/features/tasks/actions";
import type { TaskListItem } from "@/services/tasks";
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
} from "@/types";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";

export function TaskListCards({
  items,
  showAssignee,
}: {
  items: TaskListItem[];
  showAssignee?: boolean;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Ninguna</p>;
  }

  return (
    <ul className="space-y-2">
      {items.map((t) => (
        <TaskRow key={t.id} task={t} showAssignee={showAssignee} />
      ))}
    </ul>
  );
}

function TaskRow({
  task,
  showAssignee,
}: {
  task: TaskListItem;
  showAssignee?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function complete() {
    startTransition(async () => {
      const result = await completeTaskAction({
        taskId: task.id,
        leadId: task.leadId,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Tarea completada");
      router.refresh();
    });
  }

  function cancel() {
    startTransition(async () => {
      const result = await cancelTaskAction({
        taskId: task.id,
        leadId: task.leadId,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Tarea cancelada");
      router.refresh();
    });
  }

  return (
    <li
      className={cn(
        "rounded-md border border-border px-3 py-2 text-sm",
        task.isOverdue && "border-red-200 bg-red-50/60"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{TASK_TYPE_LABELS[task.type]}</Badge>
            <Badge variant="secondary">
              {TASK_PRIORITY_LABELS[task.priority]}
            </Badge>
            {task.isOverdue ? (
              <Badge className="bg-red-600 text-white hover:bg-red-600">
                Vencida
              </Badge>
            ) : (
              <Badge variant="outline">{TASK_STATUS_LABELS[task.status]}</Badge>
            )}
          </div>
          <p className="font-medium text-zinc-900">{task.title}</p>
          <p className="text-xs text-muted-foreground">
            {task.dueAt ? formatDateTime(task.dueAt) : "Sin fecha"}
            {showAssignee && task.assigneeName ? ` · ${task.assigneeName}` : ""}
          </p>
          {(task.contactName || task.neighborhood) && (
            <p className="text-xs text-muted-foreground">
              {task.leadId ? (
                <Link
                  href={`/admin/leads/${task.leadId}`}
                  className="font-medium text-zinc-800 underline-offset-2 hover:underline"
                >
                  {task.contactName ?? "Lead"}
                </Link>
              ) : (
                task.contactName
              )}
              {task.neighborhood ? ` · ${task.neighborhood}` : ""}
            </p>
          )}
        </div>
        {task.status === "PENDING" && (
          <div className="flex shrink-0 gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={complete}
            >
              <Check className="size-3.5" />
              Completar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={cancel}
            >
              Cancelar
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}
