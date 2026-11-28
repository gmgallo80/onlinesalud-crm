"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import type { TaskPriority, TaskStatus, TaskType } from "@/types";
import {
  cancelTask,
  completeTask,
  createManualTask,
  updateTask,
} from "@/services/tasks";

function mapError(err: unknown): string {
  const msg = err instanceof Error ? err.message : "Error";
  if (msg === "FORBIDDEN_LEAD") return "No tenés acceso a este lead";
  if (msg === "FORBIDDEN_TASK") return "No tenés acceso a esta tarea";
  if (msg === "FORBIDDEN_ASSIGNEE") {
    return "No podés asignar la tarea a otro usuario";
  }
  if (msg === "ASSIGNEE_REQUIRED" || msg === "ASSIGNEE_NOT_FOUND") {
    return "Seleccioná un responsable válido";
  }
  if (msg === "TITLE_REQUIRED") return "El título es obligatorio";
  if (msg === "DUE_REQUIRED") return "La fecha es obligatoria";
  if (msg === "TASK_NOT_FOUND") return "Tarea no encontrada";
  if (msg === "USER_REQUIRED") return "Usuario no encontrado. Ejecutá el seed.";
  return msg;
}

function revalidateTasks(leadId?: string | null) {
  revalidatePath("/admin/tasks");
  revalidatePath("/admin");
  if (leadId) revalidatePath(`/admin/leads/${leadId}`);
}

export async function createTaskAction(input: {
  title: string;
  leadId: string;
  assignedToId?: string | null;
  dueDate: string;
  dueTime?: string | null;
  type?: TaskType;
  priority?: TaskPriority;
  notes?: string | null;
}) {
  const session = await requireAuth();
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const orgId = await getDefaultOrganizationId();
    const dbUserId = await resolveDbUserId(session);
    const result = await createManualTask(db, {
      session,
      dbUserId,
      orgId,
      ...input,
    });
    revalidateTasks(input.leadId);
    return { ok: true, taskId: result.taskId };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}

export async function updateTaskAction(input: {
  taskId: string;
  title: string;
  assignedToId?: string | null;
  dueDate: string;
  dueTime?: string | null;
  type?: TaskType;
  priority?: TaskPriority;
  notes?: string | null;
  status?: TaskStatus;
  leadId?: string | null;
}) {
  const session = await requireAuth();
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const orgId = await getDefaultOrganizationId();
    const dbUserId = await resolveDbUserId(session);
    await updateTask(db, {
      session,
      dbUserId,
      orgId,
      ...input,
    });
    revalidateTasks(input.leadId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}

export async function completeTaskAction(input: {
  taskId: string;
  leadId?: string | null;
}) {
  const session = await requireAuth();
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const orgId = await getDefaultOrganizationId();
    const dbUserId = await resolveDbUserId(session);
    const result = await completeTask(db, {
      session,
      dbUserId,
      orgId,
      taskId: input.taskId,
      actorName: session.fullName,
    });
    revalidateTasks(input.leadId);
    return { ok: true, completedAt: result.completedAt.toISOString() };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}

export async function cancelTaskAction(input: {
  taskId: string;
  leadId?: string | null;
}) {
  const session = await requireAuth();
  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  try {
    const orgId = await getDefaultOrganizationId();
    const dbUserId = await resolveDbUserId(session);
    await cancelTask(db, {
      session,
      dbUserId,
      orgId,
      taskId: input.taskId,
      actorName: session.fullName,
    });
    revalidateTasks(input.leadId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: mapError(err) };
  }
}
