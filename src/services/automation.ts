import { and, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";

import type { Database } from "@/db";
import { automationExecutions, automationRules } from "@/db/automation";
import { contactTagAssignments, contactTagGroups, contactTags } from "@/db/contact-tags";
import { contacts, emailTemplates, leads, tasks } from "@/db/schema";
import { matchesEvent, parseAction, parseTrigger, requiredTag, type ActionConfig, type TriggerConfig } from "@/features/automation/types";
import { isTemplateKey } from "@/integrations/whatsapp/templates";
import { logger } from "@/lib/logger";

export type AutomationEvent =
  | { type: "LEAD_CREATED"; leadId: string; source: string | null }
  | { type: "STAGE_ENTERED"; leadId: string; stage: string }
  | { type: "TAG_ADDED"; contactId: string; tagIds: string[] };

type Rule = typeof automationRules.$inferSelect;
type Target = { leadId: string | null; contactId: string };

function configs(rule: Rule): { trigger: TriggerConfig; action: ActionConfig } | null {
  try {
    return { trigger: parseTrigger(rule.triggerType, rule.triggerConfig), action: parseAction(rule.actionType, rule.actionConfig) };
  } catch {
    return null;
  }
}

/** Latest opportunity of the contact that is not archived (fallback: latest). */
async function leadForContact(db: Database, orgId: string, contactId: string): Promise<string | null> {
  const rows = await db.select({ id: leads.id, archivedAt: leads.archivedAt }).from(leads)
    .where(and(eq(leads.organizationId, orgId), eq(leads.contactId, contactId))).orderBy(desc(leads.createdAt)).limit(10);
  return (rows.find((r) => !r.archivedAt) ?? rows[0])?.id ?? null;
}

async function record(db: Database, orgId: string, rule: Rule, target: Target, status: "OK" | "FAILED" | "SKIPPED", detail: string | null) {
  await db.insert(automationExecutions).values({ organizationId: orgId, ruleId: rule.id, leadId: target.leadId, contactId: target.contactId, status, detail: detail?.slice(0, 500) ?? null });
  if (status === "OK") {
    await db.update(automationRules).set({ runCount: sql`${automationRules.runCount} + 1`, lastRunAt: new Date() }).where(eq(automationRules.id, rule.id));
  }
}

/** Adds/removes a tag on a contact (respecting single-choice groups). Doesn't fire other rules. */
async function changeTag(db: Database, orgId: string, contactId: string, tagId: string, add: boolean): Promise<string | null> {
  const [tag] = await db.select({ id: contactTags.id, groupId: contactTags.groupId, exclusive: contactTagGroups.isExclusive, name: contactTags.name })
    .from(contactTags).innerJoin(contactTagGroups, eq(contactTagGroups.id, contactTags.groupId))
    .where(and(eq(contactTags.id, tagId), eq(contactTags.organizationId, orgId))).limit(1);
  if (!tag) return "La etiqueta ya no existe";
  if (!add) {
    await db.delete(contactTagAssignments).where(and(eq(contactTagAssignments.organizationId, orgId), eq(contactTagAssignments.contactId, contactId), eq(contactTagAssignments.tagId, tagId)));
    return null;
  }
  if (tag.exclusive) {
    const siblings = db.select({ id: contactTags.id }).from(contactTags).where(and(eq(contactTags.groupId, tag.groupId), sql`${contactTags.id} <> ${tagId}`));
    await db.delete(contactTagAssignments).where(and(eq(contactTagAssignments.organizationId, orgId), eq(contactTagAssignments.contactId, contactId), inArray(contactTagAssignments.tagId, siblings)));
  }
  await db.insert(contactTagAssignments).values({ contactId, tagId, organizationId: orgId }).onConflictDoNothing();
  return null;
}

/** Runs one action. Returns [status, detail]. */
export async function executeAction(db: Database, orgId: string, action: ActionConfig, target: Target): Promise<["OK" | "FAILED" | "SKIPPED", string | null]> {
  switch (action.type) {
    case "CREATE_TASK": {
      let assignedToId: string | null = null;
      if (target.leadId) {
        const [lead] = await db.select({ assignedToId: leads.assignedToId }).from(leads).where(and(eq(leads.id, target.leadId), eq(leads.organizationId, orgId))).limit(1);
        assignedToId = lead?.assignedToId ?? null;
        const [dup] = await db.select({ id: tasks.id }).from(tasks)
          .where(and(eq(tasks.leadId, target.leadId), eq(tasks.title, action.title), inArray(tasks.status, ["PENDING", "IN_PROGRESS"]))).limit(1);
        if (dup) return ["SKIPPED", "Ya tiene esa tarea pendiente"];
      }
      if (!target.leadId) return ["SKIPPED", "El contacto no tiene oportunidades"];
      await db.insert(tasks).values({
        organizationId: orgId, leadId: target.leadId, assignedToId, type: action.taskType, status: "PENDING", priority: action.priority,
        source: "AUTOMATION", title: action.title, dueAt: new Date(Date.now() + action.dueInHours * 3_600_000),
      });
      return ["OK", action.title];
    }
    case "ADD_TAG":
    case "REMOVE_TAG": {
      const err = await changeTag(db, orgId, target.contactId, action.tagId, action.type === "ADD_TAG");
      return err ? ["FAILED", err] : ["OK", null];
    }
    case "SEND_EMAIL": {
      if (!target.leadId) return ["SKIPPED", "El contacto no tiene oportunidades"];
      const [tpl] = await db.select().from(emailTemplates).where(and(eq(emailTemplates.id, action.templateId), eq(emailTemplates.organizationId, orgId))).limit(1);
      if (!tpl || !tpl.isActive) return ["FAILED", "La plantilla de email no existe o está inactiva"];
      const { EmailError, sendLeadEmail } = await import("./email");
      try {
        const r = await sendLeadEmail(db, { orgId, leadId: target.leadId, actorUserId: null, templateId: tpl.id, subject: tpl.subject, body: tpl.body });
        return r.status === "FAILED" ? ["FAILED", r.error ?? "No se pudo enviar"] : ["OK", r.status === "MOCK" ? "Modo prueba" : null];
      } catch (err) {
        if (err instanceof EmailError) return ["SKIPPED", err.message];
        throw err;
      }
    }
    case "SEND_WHATSAPP": {
      if (!target.leadId) return ["SKIPPED", "El contacto no tiene oportunidades"];
      if (!isTemplateKey(action.templateKey)) return ["FAILED", "Plantilla desconocida"];
      const [contact] = await db.select().from(contacts).where(and(eq(contacts.id, target.contactId), eq(contacts.organizationId, orgId))).limit(1);
      if (!contact) return ["FAILED", "Contacto no encontrado"];
      const { ensureWhatsAppConversationForLead } = await import("./whatsapp-conversation");
      const { sendLeadTemplate } = await import("./whatsapp-contact-template");
      const conv = await ensureWhatsAppConversationForLead(db, { orgId, leadId: target.leadId, contactId: contact.id, phone: contact.phone });
      if (!conv.ok) return ["SKIPPED", "Teléfono inválido para WhatsApp"];
      const r = await sendLeadTemplate(db, {
        key: action.templateKey, orgId, conversationId: conv.conversationId, leadId: target.leadId, contactId: contact.id,
        phone: contact.phone, firstName: contact.firstName, lastName: contact.lastName, actorUserId: null,
      });
      return r.ok ? ["OK", null] : ["SKIPPED", r.error];
    }
  }
}

async function contactHasTag(db: Database, orgId: string, contactId: string, tagId: string): Promise<boolean> {
  const [hit] = await db.select({ id: contactTagAssignments.tagId }).from(contactTagAssignments)
    .where(and(eq(contactTagAssignments.organizationId, orgId), eq(contactTagAssignments.contactId, contactId), eq(contactTagAssignments.tagId, tagId))).limit(1);
  return Boolean(hit);
}

async function activeRules(db: Database, orgId: string, triggerType: string): Promise<Rule[]> {
  return db.select().from(automationRules)
    .where(and(eq(automationRules.organizationId, orgId), eq(automationRules.triggerType, triggerType), eq(automationRules.isActive, true)));
}

async function runRule(db: Database, orgId: string, rule: Rule, action: ActionConfig, target: Target) {
  try {
    const [status, detail] = await executeAction(db, orgId, action, target);
    await record(db, orgId, rule, target, status, detail);
  } catch (err) {
    logger.error("automation.failed", { ruleId: rule.id, error: err instanceof Error ? err.message : "unknown" });
    await record(db, orgId, rule, target, "FAILED", err instanceof Error ? err.message : "Error").catch(() => undefined);
  }
}

/**
 * Runs the organization's rules for an event. Never throws (the triggering action already happened).
 * Tag changes made by rules don't fire other rules (no chains, no loops).
 */
export async function runAutomations(db: Database, orgId: string, event: AutomationEvent): Promise<void> {
  try {
    const rules = await activeRules(db, orgId, event.type);
    if (!rules.length) return;
    let target: Target | null = null;
    let leadCreatedAt: Date | null = null;
    if (event.type === "TAG_ADDED") {
      target = { contactId: event.contactId, leadId: await leadForContact(db, orgId, event.contactId) };
    } else {
      const [lead] = await db.select({ contactId: leads.contactId, createdAt: leads.createdAt }).from(leads).where(and(eq(leads.id, event.leadId), eq(leads.organizationId, orgId))).limit(1);
      if (!lead) return;
      target = { contactId: lead.contactId, leadId: event.leadId };
      leadCreatedAt = lead.createdAt;
    }
    for (const rule of rules) {
      const c = configs(rule);
      if (!c || !matchesEvent(c.trigger, event)) continue;
      // "Solo si el contacto tiene la etiqueta…": not recorded, so a new opportunity still runs
      // when the tag arrives later (the periodic pass re-checks the last 2 days).
      const tag = requiredTag(c.trigger);
      if (tag && !(await contactHasTag(db, orgId, target.contactId, tag))) continue;
      if (event.type === "LEAD_CREATED") {
        // Only opportunities that arrived after the rule was created.
        if (leadCreatedAt && leadCreatedAt < rule.createdAt) continue;
        const [done] = await db.select({ id: automationExecutions.id }).from(automationExecutions)
          .where(and(eq(automationExecutions.ruleId, rule.id), eq(automationExecutions.leadId, event.leadId))).limit(1);
        if (done) continue;
      }
      await runRule(db, orgId, rule, c.action, target);
    }
  } catch (err) {
    logger.error("automation.event_failed", { type: event.type, error: err instanceof Error ? err.message : "unknown" });
  }
}

/**
 * Periodic part (called with the inactivity rules, every ~10 min):
 * - "sin movimiento N días en etapa": once per idle period (a new execution only after the opportunity moved again);
 * - "oportunidad nueva": catches opportunities created by channels without a direct hook (e.g. WhatsApp), last 2 days.
 */
export async function runScheduledAutomations(db: Database, orgId: string, now = new Date()) {
  const lastMovement = sql`greatest(${leads.updatedAt}, coalesce(${leads.lastContactAt}, ${leads.updatedAt}))`;
  for (const rule of await activeRules(db, orgId, "IDLE_IN_STAGE")) {
    const c = configs(rule);
    if (!c || c.trigger.type !== "IDLE_IN_STAGE") continue;
    const before = new Date(now.getTime() - c.trigger.days * 86_400_000);
    const firedAfterMove = db.select({ x: sql`1` }).from(automationExecutions)
      .where(and(eq(automationExecutions.ruleId, rule.id), eq(automationExecutions.leadId, leads.id), sql`${automationExecutions.createdAt} >= ${lastMovement}`));
    const tag = requiredTag(c.trigger);
    const hasTag = tag
      ? sql`exists (${db.select({ x: sql`1` }).from(contactTagAssignments).where(and(eq(contactTagAssignments.contactId, leads.contactId), eq(contactTagAssignments.tagId, tag)))})`
      : sql`true`;
    const stale = await db.select({ id: leads.id, contactId: leads.contactId }).from(leads)
      .where(and(eq(leads.organizationId, orgId), isNull(leads.archivedAt), eq(leads.commercialClassification, "LEAD"),
        sql`${leads.stage}::text = ${c.trigger.stage}`, lt(lastMovement, before), sql`not exists (${firedAfterMove})`, hasTag))
      .limit(200);
    for (const l of stale) await runRule(db, orgId, rule, c.action, { leadId: l.id, contactId: l.contactId });
  }
  const created = await activeRules(db, orgId, "LEAD_CREATED");
  if (created.length) {
    const recent = await db.select({ id: leads.id, source: leads.source, createdAt: leads.createdAt }).from(leads)
      .where(and(eq(leads.organizationId, orgId), gte(leads.createdAt, new Date(now.getTime() - 2 * 86_400_000)))).limit(500);
    for (const l of recent) {
      await runAutomations(db, orgId, { type: "LEAD_CREATED", leadId: l.id, source: l.source });
    }
  }
}
