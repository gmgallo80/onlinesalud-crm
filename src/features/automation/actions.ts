"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db, isDbConfigured } from "@/db";
import { automationRules } from "@/db/automation";
import { canManageCatalog } from "@/lib/auth/policies";
import { requireCapabilityOrThrow } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import { rateLimit } from "@/lib/rate-limit";
import { countAudience, resolveAudience, runCampaign, setRecipientResponse, type OutreachChannel } from "@/services/outreach";

import { isSelfLoop, parseAction, parseAudience, parseTrigger } from "./types";

type Result = { ok: true } | { ok: false; error: string };

async function actor() {
  const session = await requireCapabilityOrThrow(canManageCatalog);
  if (!isDbConfigured()) throw new Error("Base de datos no configurada");
  return { session, orgId: await getDefaultOrganizationId(), dbUserId: await resolveDbUserId(session) };
}

function fail(err: unknown): { ok: false; error: string } {
  return { ok: false, error: err instanceof Error ? err.message : "No se pudo guardar" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RuleInput = {
  id?: string | null;
  name: string;
  triggerType: string;
  trigger: Record<string, unknown>;
  actionType: string;
  action: Record<string, unknown>;
};

export async function saveRuleAction(input: RuleInput): Promise<Result> {
  try {
    const { orgId, dbUserId } = await actor();
    const name = String(input.name ?? "").trim().slice(0, 120);
    if (!name) throw new Error("Poné un nombre a la regla");
    const trigger = parseTrigger(input.triggerType, input.trigger ?? {});
    const action = parseAction(input.actionType, input.action ?? {});
    if (isSelfLoop(trigger, action)) throw new Error("La regla agregaría la misma etiqueta que la dispara");
    const { type: triggerType, ...triggerConfig } = trigger;
    const { type: actionType, ...actionConfig } = action;
    const values = { name, triggerType, triggerConfig, actionType, actionConfig, updatedAt: new Date() };
    if (input.id) {
      if (!UUID.test(input.id)) throw new Error("Regla no encontrada");
      const rows = await db.update(automationRules).set(values)
        .where(and(eq(automationRules.id, input.id), eq(automationRules.organizationId, orgId))).returning({ id: automationRules.id });
      if (!rows.length) throw new Error("Regla no encontrada");
    } else {
      await db.insert(automationRules).values({ organizationId: orgId, createdById: dbUserId, ...values });
    }
    revalidatePath("/admin/automatizacion");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleRuleAction(id: string, isActive: boolean): Promise<Result> {
  try {
    const { orgId } = await actor();
    if (!UUID.test(String(id))) throw new Error("Regla no encontrada");
    await db.update(automationRules).set({ isActive: Boolean(isActive), updatedAt: new Date() })
      .where(and(eq(automationRules.id, id), eq(automationRules.organizationId, orgId)));
    revalidatePath("/admin/automatizacion");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteRuleAction(id: string): Promise<Result> {
  try {
    const { orgId } = await actor();
    if (!UUID.test(String(id))) throw new Error("Regla no encontrada");
    await db.delete(automationRules).where(and(eq(automationRules.id, id), eq(automationRules.organizationId, orgId)));
    revalidatePath("/admin/automatizacion");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export type AudienceInput = { include: string[]; match: "any" | "all"; exclude: string[]; includeArchived: boolean; segments?: string[] };

export async function previewAudienceAction(input: AudienceInput): Promise<
  { ok: true; total: number; withEmail: number; sample: { id: string; name: string }[] } | { ok: false; error: string }
> {
  try {
    const { orgId } = await actor();
    const audience = parseAudience(input);
    const [counts, sample] = await Promise.all([countAudience(db, orgId, audience), resolveAudience(db, orgId, audience, 8)]);
    return { ok: true, ...counts, sample: sample.map((p) => ({ id: p.id, name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.phone })) };
  } catch (err) {
    return fail(err);
  }
}

export async function runCampaignAction(input: {
  name: string;
  channel: OutreachChannel;
  audience: AudienceInput;
  action: Record<string, unknown>;
}): Promise<{ ok: true; id: string; sent: number; failed: number; skipped: number } | { ok: false; error: string }> {
  try {
    const { orgId, dbUserId, session } = await actor();
    if (!rateLimit(`campaign:${session.id}`, 5, 60_000).ok) throw new Error("Esperá un minuto entre campañas");
    const channel = input.channel;
    const actionType = channel === "EMAIL" ? "SEND_EMAIL" : channel === "WHATSAPP" ? "SEND_WHATSAPP" : channel === "TASK" ? "CREATE_TASK" : null;
    if (!actionType) throw new Error("Canal inválido");
    const action = parseAction(actionType, input.action ?? {});
    const audience = parseAudience(input.audience);
    const r = await runCampaign(db, { orgId, actorUserId: dbUserId, name: String(input.name ?? ""), channel, audience, action });
    revalidatePath("/admin/automatizacion");
    return { ok: true, id: r.id, sent: r.sent, failed: r.failed, skipped: r.skipped };
  } catch (err) {
    return fail(err);
  }
}

/** Campaign result for one person: Acepta (back to the funnel as Recontactado) / No le interesa / clear. */
export async function respondRecipientAction(campaignId: string, contactId: string, response: "ACCEPTED" | "DECLINED" | null): Promise<Result> {
  try {
    const { orgId, dbUserId } = await actor();
    if (!UUID.test(String(campaignId)) || !UUID.test(String(contactId))) throw new Error("Datos inválidos");
    if (response !== null && response !== "ACCEPTED" && response !== "DECLINED") throw new Error("Resultado inválido");
    const r = await setRecipientResponse(db, { orgId, campaignId, contactId, response, actorUserId: dbUserId });
    revalidatePath(`/admin/automatizacion/campanas/${campaignId}`);
    revalidatePath("/admin/pipeline");
    revalidatePath("/admin/archivados");
    if (r.leadId) revalidatePath(`/admin/leads/${r.leadId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
