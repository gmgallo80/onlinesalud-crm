"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addNote } from "@/features/leads/actions";
import {
  NewTaskButton,
  type TaskAssigneeOption,
  type TaskLeadOption,
} from "@/features/tasks/create-task-dialog";
import { TaskListCards } from "@/features/tasks/task-list";
import type { TaskListItem } from "@/services/tasks";

export function AddNoteForm({ leadId }: { leadId: string }) {
  const [pending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    const body = String(formData.get("body") ?? "");
    startTransition(async () => {
      const result = await addNote({ leadId, body });
      if (result.ok) {
        toast.success("Nota agregada");
        (document.getElementById("note-form") as HTMLFormElement)?.reset();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <form id="note-form" action={handleSubmit} className="space-y-2">
      <Textarea name="body" placeholder="Escribir nota…" rows={3} required />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Guardando…" : "Agregar nota"}
      </Button>
    </form>
  );
}

export function LeadTasksSection({
  leadId,
  leadLabel,
  pendingTasks,
  completedTasks,
  assignees,
  fixedAssigneeId,
  canChooseAssignee,
}: {
  leadId: string;
  leadLabel: string;
  pendingTasks: TaskListItem[];
  completedTasks: TaskListItem[];
  assignees: TaskAssigneeOption[];
  fixedAssigneeId?: string | null;
  canChooseAssignee: boolean;
}) {
  const leads: TaskLeadOption[] = [{ id: leadId, label: leadLabel }];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <NewTaskButton
          leads={leads}
          assignees={assignees}
          fixedLeadId={leadId}
          fixedAssigneeId={fixedAssigneeId}
          canChooseAssignee={canChooseAssignee}
          label="Crear tarea"
        />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Pendientes ({pendingTasks.length})
        </h4>
        <TaskListCards items={pendingTasks} showAssignee={canChooseAssignee} />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Completadas ({completedTasks.length})
        </h4>
        <TaskListCards
          items={completedTasks}
          showAssignee={canChooseAssignee}
        />
      </div>
    </div>
  );
}
