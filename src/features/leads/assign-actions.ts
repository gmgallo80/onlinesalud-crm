"use server";

import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { canAssignLead } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { logger } from "@/lib/logger";
import { getDefaultOrganizationId } from "@/lib/org";
import { assignLead } from "@/services/ownership";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function assignLeadAction(input: {
  leadId: string;
  assigneeUserId: string | null;
}) {
  const session = await requireAuth();

  if (!canAssignLead(session.role)) {
    return { ok: false, error: "No tenés permiso para asignar leads" };
  }

  if (!isDbConfigured()) {
    return { ok: false, error: "Base de datos no configurada" };
  }

  const leadId = typeof input?.leadId === "string" ? input.leadId : "";
  const assigneeUserId = input?.assigneeUserId ?? null;
  if (
    !UUID_RE.test(leadId) ||
    (assigneeUserId !== null &&
      (typeof assigneeUserId !== "string" || !UUID_RE.test(assigneeUserId)))
  ) {
    return { ok: false, error: "Solicitud inválida" };
  }

  const orgId = await getDefaultOrganizationId();
  const actorUserId = await resolveDbUserId(session);

  try {
    await assignLead({
      db,
      orgId,
      leadId,
      newAssigneeUserId: assigneeUserId,
      actorUserId,
      actorRole: session.role,
      actorName: session.fullName,
    });

    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath("/admin/pipeline");
    revalidatePath("/admin/inbox");
    revalidatePath("/admin");

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al asignar";
    if (message === "FORBIDDEN_ASSIGN") {
      return { ok: false, error: "No tenés permiso para asignar leads" };
    }
    if (message === "LEAD_NOT_FOUND") {
      return { ok: false, error: "Lead no encontrado" };
    }
    if (message === "ASSIGNEE_NOT_FOUND") {
      return { ok: false, error: "Vendedor no encontrado" };
    }
    logger.error("lead.assign_failed", { error: message.slice(0, 200) });
    return { ok: false, error: "No pudimos actualizar el responsable. Intentá nuevamente." };
  }
}
