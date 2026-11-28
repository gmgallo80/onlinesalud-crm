"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createTaskAction } from "@/features/tasks/actions";
import type { TaskPriority, TaskType } from "@/types";
import { TASK_PRIORITY_LABELS, TASK_TYPE_LABELS } from "@/types";

export type TaskLeadOption = { id: string; label: string };
export type TaskAssigneeOption = { id: string; fullName: string };

const TYPE_OPTIONS = Object.keys(TASK_TYPE_LABELS) as TaskType[];
const PRIORITY_OPTIONS: TaskPriority[] = ["LOW", "MEDIUM", "HIGH"];

type CreateTaskDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leads: TaskLeadOption[];
  assignees: TaskAssigneeOption[];
  /** When set, lead is locked (lead detail) */
  fixedLeadId?: string;
  /** When set, assignee is locked (AGENT) */
  fixedAssigneeId?: string | null;
  canChooseAssignee: boolean;
};

export function CreateTaskDialog({
  open,
  onOpenChange,
  leads,
  assignees,
  fixedLeadId,
  fixedAssigneeId,
  canChooseAssignee,
}: CreateTaskDialogProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const defaultLead = fixedLeadId ?? leads[0]?.id ?? "";
  const defaultAssignee = fixedAssigneeId ?? assignees[0]?.id ?? "";

  const [title, setTitle] = useState("");
  const [leadId, setLeadId] = useState(defaultLead);
  const [assignedToId, setAssignedToId] = useState(defaultAssignee);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  });
  const [dueTime, setDueTime] = useState("09:00");
  const [type, setType] = useState<TaskType>("FOLLOW_UP");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [notes, setNotes] = useState("");

  const effectiveLeadId = fixedLeadId ?? leadId;
  const effectiveAssignee = canChooseAssignee
    ? assignedToId
    : fixedAssigneeId ?? assignedToId;

  function reset() {
    setTitle("");
    setLeadId(defaultLead);
    setAssignedToId(defaultAssignee);
    setDueDate(new Date().toISOString().slice(0, 10));
    setDueTime("09:00");
    setType("FOLLOW_UP");
    setPriority("MEDIUM");
    setNotes("");
  }

  function submit() {
    startTransition(async () => {
      const result = await createTaskAction({
        title,
        leadId: effectiveLeadId,
        assignedToId: effectiveAssignee,
        dueDate,
        dueTime,
        type,
        priority,
        notes,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Tarea creada");
      reset();
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nueva tarea</DialogTitle>
          <DialogDescription>
            Creá un seguimiento manual vinculado a un lead.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Field label="Título *">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>

          {!fixedLeadId && (
            <Field label="Lead / Contacto *">
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
              >
                {leads.length === 0 ? (
                  <option value="">Sin leads disponibles</option>
                ) : (
                  leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))
                )}
              </select>
            </Field>
          )}

          <Field label="Asignado a *">
            {canChooseAssignee ? (
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
              >
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                value={
                  assignees.find((a) => a.id === effectiveAssignee)?.fullName ??
                  "Vos"
                }
                disabled
              />
            )}
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Fecha *">
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Hora">
              <Input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Tipo">
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={type}
                onChange={(e) => setType(e.target.value as TaskType)}
              >
                {TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {TASK_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Prioridad">
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {TASK_PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Descripción / Nota">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
            />
          </Field>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || !title.trim() || !effectiveLeadId || !dueDate}
            onClick={submit}
          >
            Crear tarea
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NewTaskButton(props: Omit<CreateTaskDialogProps, "open" | "onOpenChange"> & {
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { label = "Nueva tarea", ...dialogProps } = props;

  return (
    <>
      <Button type="button" className="min-h-11 w-full sm:w-auto" onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        {label}
      </Button>
      <CreateTaskDialog open={open} onOpenChange={setOpen} {...dialogProps} />
    </>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
