"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { contacts, leadHealthNotes, leads } from "@/db/schema";
import { familyGroupFromFormData } from "@/features/leads/family-group";
import { isTemplateKey, type WhatsAppTemplateKey } from "@/integrations/whatsapp/templates";
import { canViewHealthData, canViewLead } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { parseMoneyInput } from "@/lib/money";
import { getDefaultOrganizationId } from "@/lib/org";
import { rateLimit } from "@/lib/rate-limit";
import { logActivity } from "@/services/activities";
import { EmailError, sendLeadEmail } from "@/services/email";
import { assertProviderPlan } from "@/services/health-providers";
import { computeLeadScore } from "@/services/scoring";
import { ensureWhatsAppConversationForLead } from "@/services/whatsapp-conversation";
import { sendLeadTemplate } from "@/services/whatsapp-contact-template";
import { isIncomeType, type Timeline } from "@/types";

type Result = { ok: true } | { ok: false; error: string };

const TIMELINES: Timeline[] = ["ASAP", "1_3_MONTHS", "3_6_MONTHS", "EVALUATING"];

function str(fd: FormData, key: string, max = 500): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

async function loadAccessibleLead(leadId: string) {
  const session = await requireAuth();
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  const lead = await db.query.leads.findFirst({
    where: and(eq(leads.id, leadId), eq(leads.organizationId, orgId)),
  });
  if (!lead || !canViewLead(session, lead, dbUserId)) throw new Error("No tenés acceso a esta oportunidad");
  return { session, orgId, dbUserId, lead };
}

function fail(err: unknown, fallback: string): { ok: false; error: string } {
  return { ok: false, error: err instanceof Error ? err.message : fallback };
}

/** Datos del grupo familiar, ingreso, zona e interés (lo que define la cotización). */
export async function updateLeadHealthPlanData(leadId: string, formData: FormData): Promise<Result> {
  try {
    const { orgId, dbUserId, lead } = await loadAccessibleLead(leadId);

    const familyGroup = familyGroupFromFormData(formData);
    const incomeRaw = str(formData, "incomeType", 40);
    const incomeType = incomeRaw && isIncomeType(incomeRaw) ? incomeRaw : null;
    const timelineRaw = str(formData, "timeline", 20);
    const timeline = TIMELINES.includes(timelineRaw as Timeline) ? (timelineRaw as Timeline) : null;
    const salaryRaw = str(formData, "grossSalary", 40);
    const grossSalary = salaryRaw ? parseMoneyInput(salaryRaw) : null;
    if (salaryRaw && grossSalary == null) return { ok: false, error: "Sueldo bruto inválido" };
    const interestedProviderId = str(formData, "interestedProviderId", 40);
    await assertProviderPlan(db, orgId, interestedProviderId, null);

    const patch = {
      familyGroup,
      incomeType,
      grossSalary,
      currentCoverage: str(formData, "currentCoverage", 120),
      zone: str(formData, "zone", 80),
      timeline,
      interestedProviderId,
      observations: str(formData, "observations", 4000),
    };
    const score = computeLeadScore({
      timeline,
      familyMembersWithAge: familyGroup.filter((m) => m.age != null).length,
      incomeType,
      zone: patch.zone,
      hasInterestedProvider: Boolean(interestedProviderId),
      whatsappResponded: Boolean(lead.lastContactAt),
    });

    await db
      .update(leads)
      .set({ ...patch, score: score.score, scoreBand: score.band, scoreBreakdown: score.breakdown, updatedAt: new Date() })
      .where(eq(leads.id, lead.id));
    await logActivity(db, {
      organizationId: orgId,
      leadId: lead.id,
      contactId: lead.contactId,
      actorUserId: dbUserId,
      type: "lead_updated",
      description: "Datos de cobertura actualizados",
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudieron guardar los datos");
  }
}

/** Prepaga, plan y valor cotizados. */
export async function updateLeadQuote(leadId: string, formData: FormData): Promise<Result> {
  try {
    const { orgId, dbUserId, lead } = await loadAccessibleLead(leadId);
    const quotedProviderId = str(formData, "quotedProviderId", 40);
    const quotedPlanId = str(formData, "quotedPlanId", 40);
    await assertProviderPlan(db, orgId, quotedProviderId, quotedPlanId);
    const amountRaw = str(formData, "quotedAmount", 40);
    const quotedAmount = amountRaw ? parseMoneyInput(amountRaw) : null;
    if (amountRaw && quotedAmount == null) return { ok: false, error: "Valor cotizado inválido" };
    const enrollmentRaw = str(formData, "enrollmentDate", 10);
    if (enrollmentRaw && !/^\d{4}-\d{2}-\d{2}$/.test(enrollmentRaw)) return { ok: false, error: "Fecha de alta inválida" };

    const now = new Date();
    await db
      .update(leads)
      .set({
        quotedProviderId,
        quotedPlanId,
        quotedAmount,
        quotedAt: quotedProviderId && !lead.quotedAt ? now : lead.quotedAt,
        enrollmentDate: enrollmentRaw,
        updatedAt: now,
      })
      .where(eq(leads.id, lead.id));
    await logActivity(db, {
      organizationId: orgId,
      leadId: lead.id,
      contactId: lead.contactId,
      actorUserId: dbUserId,
      type: "quote_updated",
      description: quotedProviderId ? "Cotización actualizada" : "Cotización borrada",
      metadata: { quotedProviderId, quotedPlanId, quotedAmount },
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo guardar la cotización");
  }
}

/**
 * Preexistencias. Restricted (view_health_data + ownership for sellers).
 * The activity log records that it changed, never the content.
 */
export async function saveLeadHealthNotes(
  leadId: string,
  input: { body: string; hasPreexisting: boolean | null; weightKg?: string | null; heightCm?: string | null; lastMenstruationDate?: string | null }
): Promise<Result> {
  try {
    const { session, orgId, dbUserId, lead } = await loadAccessibleLead(leadId);
    if (!canViewHealthData(session, lead, dbUserId)) {
      return { ok: false, error: "No tenés permiso para ver datos de salud" };
    }
    const body = input.body.trim().slice(0, 4000);
    const weightRaw = (input.weightKg ?? "").toString().trim().replace(",", ".");
    const weight = weightRaw ? Number(weightRaw) : null;
    if (weight != null && (!Number.isFinite(weight) || weight < 1 || weight > 400)) return { ok: false, error: "Peso inválido" };
    const heightRaw = (input.heightCm ?? "").toString().trim();
    const height = heightRaw ? Number(heightRaw) : null;
    if (height != null && (!Number.isInteger(height) || height < 30 || height > 250)) return { ok: false, error: "Altura inválida (en cm)" };
    const fum = (input.lastMenstruationDate ?? "").trim() || null;
    if (fum && !/^\d{4}-\d{2}-\d{2}$/.test(fum)) return { ok: false, error: "Fecha inválida" };
    const metrics = { weightKg: weight != null ? String(weight) : null, heightCm: height, lastMenstruationDate: fum };
    const now = new Date();
    if (!body && input.hasPreexisting == null && weight == null && height == null && !fum) {
      await db.delete(leadHealthNotes).where(and(eq(leadHealthNotes.leadId, lead.id), eq(leadHealthNotes.organizationId, orgId)));
    } else {
      await db
        .insert(leadHealthNotes)
        .values({ organizationId: orgId, leadId: lead.id, body, hasPreexisting: input.hasPreexisting, ...metrics, updatedById: dbUserId })
        .onConflictDoUpdate({
          target: leadHealthNotes.leadId,
          set: { body, hasPreexisting: input.hasPreexisting, ...metrics, updatedById: dbUserId, updatedAt: now },
        });
    }
    await logActivity(db, {
      organizationId: orgId,
      leadId: lead.id,
      contactId: lead.contactId,
      actorUserId: dbUserId,
      type: "health_notes_updated",
      description: "Datos de salud actualizados (contenido restringido)",
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudieron guardar los datos de salud");
  }
}

export async function updateContactEmail(leadId: string, email: string): Promise<Result> {
  try {
    const { orgId, lead } = await loadAccessibleLead(leadId);
    const value = email.trim().toLowerCase();
    if (value && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(value)) return { ok: false, error: "Email inválido" };
    await db
      .update(contacts)
      .set({ email: value || null, updatedAt: new Date() })
      .where(and(eq(contacts.id, lead.contactId), eq(contacts.organizationId, orgId)));
    revalidatePath(`/admin/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err, "No se pudo guardar el email");
  }
}

export async function sendLeadEmailAction(input: {
  leadId: string;
  templateId: string | null;
  subject: string;
  body: string;
}): Promise<
  | { ok: true; status: "SENT" | "MOCK"; missing: string[] }
  | { ok: false; error: string }
> {
  try {
    const { orgId, dbUserId, lead, session } = await loadAccessibleLead(input.leadId);
    const rl = rateLimit(`email:${dbUserId ?? session.id}`, 30, 60_000);
    if (!rl.ok) return { ok: false, error: "Demasiados envíos. Esperá un momento." };
    const result = await sendLeadEmail(db, {
      orgId,
      leadId: lead.id,
      actorUserId: dbUserId,
      templateId: input.templateId,
      subject: input.subject,
      body: input.body,
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    if (result.status === "FAILED") return { ok: false, error: result.error ?? "No se pudo enviar el email" };
    return { ok: true, status: result.status, missing: result.missing };
  } catch (err) {
    if (err instanceof EmailError) return { ok: false, error: err.message };
    return fail(err, "No se pudo enviar el email");
  }
}

/** Sends an approved WhatsApp template from the opportunity (creates the chat if needed). */
export async function sendLeadWhatsAppTemplateAction(
  leadId: string,
  key: WhatsAppTemplateKey
): Promise<{ ok: true; conversationId: string } | { ok: false; error: string }> {
  try {
    if (!isTemplateKey(key)) return { ok: false, error: "Plantilla desconocida" };
    const { orgId, dbUserId, lead, session } = await loadAccessibleLead(leadId);
    if (lead.commercialClassification === "NO_LEAD") return { ok: false, error: "La oportunidad está marcada como No Lead" };
    const rl = rateLimit(`wa-tpl:${dbUserId ?? session.id}`, 20, 60_000);
    if (!rl.ok) return { ok: false, error: "Demasiados envíos. Esperá un momento." };
    const contact = await db.query.contacts.findFirst({
      where: and(eq(contacts.id, lead.contactId), eq(contacts.organizationId, orgId)),
    });
    if (!contact) return { ok: false, error: "Contacto no encontrado" };
    const ensured = await ensureWhatsAppConversationForLead(db, {
      orgId,
      leadId: lead.id,
      contactId: contact.id,
      phone: contact.phone,
    });
    if (!ensured.ok) return { ok: false, error: "Teléfono inválido para WhatsApp" };
    const result = await sendLeadTemplate(db, {
      key,
      orgId,
      conversationId: ensured.conversationId,
      leadId: lead.id,
      contactId: contact.id,
      phone: contact.phone,
      firstName: contact.firstName,
      lastName: contact.lastName,
      actorUserId: dbUserId,
    });
    revalidatePath(`/admin/leads/${lead.id}`);
    revalidatePath("/admin/inbox");
    if (!result.ok) return { ok: false, error: result.error };
    return { ok: true, conversationId: result.conversationId };
  } catch (err) {
    return fail(err, "No se pudo enviar la plantilla");
  }
}
