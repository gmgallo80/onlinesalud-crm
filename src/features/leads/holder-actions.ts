"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { leads } from "@/db/schema";
import { canViewLead } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { parseMoneyInput } from "@/lib/money";
import { getDefaultOrganizationId } from "@/lib/org";
import { logActivity } from "@/services/activities";

type Result = { ok: true } | { ok: false; error: string };

function str(fd: FormData, key: string, max = 200): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

async function loadLead(leadId: string) {
  const session = await requireAuth();
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, leadId), eq(leads.organizationId, orgId)) });
  if (!lead || !canViewLead(session, lead, dbUserId)) throw new Error("No tenés acceso a esta oportunidad");
  return { orgId, dbUserId, lead };
}

function fail(err: unknown, fallback: string): Result {
  return { ok: false, error: err instanceof Error ? err.message : fallback };
}

const DIGITS = /^\d+$/;

/** Datos del titular y del pagador (para la solicitud de alta). */
export async function updateLeadHolderData(leadId: string, fd: FormData): Promise<Result> {
  try {
    const { orgId, dbUserId, lead } = await loadLead(leadId);
    const dni = str(fd, "holderDni", 12)?.replace(/\D/g, "") || null;
    if (dni && (!DIGITS.test(dni) || dni.length < 6 || dni.length > 9)) return { ok: false, error: "DNI inválido" };
    const cuil = str(fd, "holderCuil", 14)?.replace(/\D/g, "") || null;
    if (cuil && cuil.length !== 11) return { ok: false, error: "CUIL inválido (11 dígitos)" };
    const payerCuil = str(fd, "payerCuil", 14)?.replace(/\D/g, "") || null;
    if (payerCuil && payerCuil.length !== 11) return { ok: false, error: "CUIL del pagador inválido (11 dígitos)" };
    const birth = str(fd, "holderBirthDate", 10);
    if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) return { ok: false, error: "Fecha de nacimiento inválida" };
    const sexRaw = str(fd, "holderSex", 1);
    const sex = sexRaw && ["F", "M", "X"].includes(sexRaw) ? sexRaw : null;
    const contributionsRaw = str(fd, "holderContributions", 40);
    const contributions = contributionsRaw ? parseMoneyInput(contributionsRaw) : null;
    if (contributionsRaw && contributions == null) return { ok: false, error: "Aportes inválidos" };
    const payerEmail = str(fd, "payerEmail", 160)?.toLowerCase() ?? null;
    if (payerEmail && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(payerEmail)) return { ok: false, error: "Email del pagador inválido" };
    const payerIsHolder = fd.get("payerIsHolder") === "on";

    await db.update(leads).set({
      holderDni: dni,
      holderCuil: cuil,
      holderAddress: str(fd, "holderAddress", 200),
      holderNationality: str(fd, "holderNationality", 60),
      holderMaritalStatus: str(fd, "holderMaritalStatus", 30),
      holderBirthDate: birth,
      holderSex: sex,
      holderContributions: contributions,
      payerIsHolder,
      payerName: payerIsHolder ? null : str(fd, "payerName", 120),
      payerEmail: payerIsHolder ? null : payerEmail,
      payerCuil: payerIsHolder ? null : payerCuil,
      updatedAt: new Date(),
    }).where(and(eq(leads.id, lead.id), eq(leads.organizationId, orgId)));
    await logActivity(db, { organizationId: orgId, leadId: lead.id, contactId: lead.contactId, actorUserId: dbUserId, type: "lead_updated", description: "Datos del titular actualizados" });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudieron guardar los datos del titular");
  }
}

/** Marcas rápidas de seguimiento: respondió / interesado. */
export async function setLeadFlags(leadId: string, flags: { responded?: boolean; interested?: boolean }): Promise<Result> {
  try {
    const { orgId, lead } = await loadLead(leadId);
    const patch: { responded?: boolean; interested?: boolean; updatedAt: Date } = { updatedAt: new Date() };
    if (typeof flags.responded === "boolean") patch.responded = flags.responded;
    if (typeof flags.interested === "boolean") patch.interested = flags.interested;
    await db.update(leads).set(patch).where(and(eq(leads.id, lead.id), eq(leads.organizationId, orgId)));
    revalidatePath(`/admin/leads/${lead.id}`);
    revalidatePath("/admin/pipeline");
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo guardar");
  }
}

/** Comentario para administración (lo ven el equipo y gerencia, nunca el cliente). */
export async function updateAdminComment(leadId: string, comment: string): Promise<Result> {
  try {
    const { orgId, lead } = await loadLead(leadId);
    const value = comment.trim().slice(0, 2000) || null;
    await db.update(leads).set({ adminComment: value, updatedAt: new Date() }).where(and(eq(leads.id, lead.id), eq(leads.organizationId, orgId)));
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo guardar el comentario");
  }
}
