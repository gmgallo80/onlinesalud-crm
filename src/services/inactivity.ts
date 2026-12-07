import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import type { Database } from "@/db";
import { leads, settings } from "@/db/schema";
import { logActivity } from "./activities";
import { transitionLeadStage } from "./pipeline";

export const INACTIVITY_SETTINGS_KEY = "inactivity_rules";
const LAST_RUN_KEY = "inactivity_rules_last_run";

export type InactivityRules = {
  enabled: boolean;
  /** 1ª gestión (Contactado) sin movimiento → Nunca respondieron. */
  contactedDays: number;
  /** Cotizado sin movimiento → Nunca respondieron. */
  quotedDays: number;
  /** Nunca respondieron → Archivados. */
  noResponseArchiveDays: number;
  /** Perdido por otro motivo → Archivados. */
  lostArchiveDays: number;
};

export const DEFAULT_INACTIVITY_RULES: InactivityRules = {
  enabled: true,
  contactedDays: 15,
  quotedDays: 35,
  noResponseArchiveDays: 30,
  lostArchiveDays: 30,
};

function days(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : fallback;
}

export function normalizeInactivityRules(raw: unknown): InactivityRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_INACTIVITY_RULES;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    contactedDays: days(r.contactedDays, d.contactedDays),
    quotedDays: days(r.quotedDays, d.quotedDays),
    noResponseArchiveDays: days(r.noResponseArchiveDays, d.noResponseArchiveDays),
    lostArchiveDays: days(r.lostArchiveDays, d.lostArchiveDays),
  };
}

export async function getInactivityRules(db: Database, orgId: string): Promise<InactivityRules> {
  const [row] = await db.select({ value: settings.value }).from(settings)
    .where(and(eq(settings.organizationId, orgId), eq(settings.key, INACTIVITY_SETTINGS_KEY))).limit(1);
  return normalizeInactivityRules(row?.value);
}

export async function saveInactivityRules(db: Database, orgId: string, rules: InactivityRules) {
  const value = { ...normalizeInactivityRules(rules) };
  await db.insert(settings).values({ organizationId: orgId, key: INACTIVITY_SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: [settings.organizationId, settings.key], set: { value, updatedAt: new Date() } });
}

/** Last time the seller or the client moved the opportunity. */
const lastMovement = sql`greatest(${leads.updatedAt}, coalesce(${leads.lastContactAt}, ${leads.updatedAt}))`;

export type InactivityRunResult = { noResponse: number; archived: number; skipped?: boolean };

/**
 * Applies the organization's inactivity rules. Throttled (every 10 minutes per org)
 * unless `force`. Documentation / Enviado / Alta are never moved automatically.
 */
export async function applyInactivityRules(db: Database, orgId: string, opts: { force?: boolean; now?: Date } = {}): Promise<InactivityRunResult> {
  const now = opts.now ?? new Date();
  if (!opts.force) {
    const [last] = await db.select({ value: settings.value }).from(settings)
      .where(and(eq(settings.organizationId, orgId), eq(settings.key, LAST_RUN_KEY))).limit(1);
    const at = Number(last?.value?.at ?? 0);
    if (now.getTime() - at < 10 * 60_000) return { noResponse: 0, archived: 0, skipped: true };
  }
  await db.insert(settings).values({ organizationId: orgId, key: LAST_RUN_KEY, value: { at: now.getTime() } })
    .onConflictDoUpdate({ target: [settings.organizationId, settings.key], set: { value: { at: now.getTime() }, updatedAt: now } });

  try {
    const { runScheduledAutomations } = await import("./automation");
    await runScheduledAutomations(db, orgId, now);
  } catch {
    /* automations never block the inactivity rules */
  }
  const rules = await getInactivityRules(db, orgId);
  if (!rules.enabled) return { noResponse: 0, archived: 0 };
  const before = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const base = [eq(leads.organizationId, orgId), isNull(leads.archivedAt), eq(leads.commercialClassification, "LEAD" as const)];

  let noResponse = 0;
  for (const [stage, d] of [["CONTACTED", rules.contactedDays], ["QUOTED", rules.quotedDays]] as const) {
    const stale = await db.select({ id: leads.id }).from(leads)
      .where(and(...base, eq(leads.stage, stage), lt(lastMovement, before(d))))
      .orderBy(asc(leads.updatedAt)).limit(500);
    for (const { id } of stale) {
      try {
        await transitionLeadStage(db, { leadId: id, orgId, toStage: "LOST", lostReason: "NO_RESPONSE", lostComment: `Automático: ${d} días sin movimiento`, userId: null });
        noResponse++;
      } catch {
        /* keep going with the rest */
      }
    }
  }

  let archived = 0;
  for (const [cond, d, reason] of [
    [eq(leads.lostReason, "NO_RESPONSE"), rules.noResponseArchiveDays, "NO_RESPONSE"],
    [and(isNotNull(leads.lostReason), ne(leads.lostReason, "NO_RESPONSE")), rules.lostArchiveDays, "LOST"],
  ] as const) {
    const rows = await db.select({ id: leads.id, contactId: leads.contactId }).from(leads)
      .where(and(...base, eq(leads.stage, "LOST"), cond, lt(lastMovement, before(d))))
      .limit(1000);
    if (!rows.length) continue;
    await db.update(leads).set({ archivedAt: now, archivedReason: reason })
      .where(and(eq(leads.organizationId, orgId), inArray(leads.id, rows.map((r) => r.id)), isNull(leads.archivedAt)));
    for (const r of rows) {
      await logActivity(db, { organizationId: orgId, leadId: r.id, contactId: r.contactId, type: "lead_archived", description: `Archivada: ${d} días sin movimiento` });
    }
    archived += rows.length;
  }
  return { noResponse, archived };
}

/** Manual "archivar". */
export async function archiveLead(db: Database, input: { orgId: string; leadId: string; actorUserId: string | null }) {
  const [row] = await db.update(leads).set({ archivedAt: new Date(), archivedReason: "MANUAL" })
    .where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId), isNull(leads.archivedAt), ne(leads.stage, "WON")))
    .returning({ id: leads.id, contactId: leads.contactId });
  if (!row) throw new Error("No se puede archivar esta oportunidad");
  await logActivity(db, { organizationId: input.orgId, leadId: row.id, contactId: row.contactId, actorUserId: input.actorUserId, type: "lead_archived", description: "Oportunidad archivada" });
}

/** Back from Archivados: Contactado (1ª gestión) and a fresh inactivity clock. */
export async function reactivateLead(db: Database, input: { orgId: string; leadId: string; actorUserId: string | null }) {
  const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)) });
  if (!lead || !lead.archivedAt) throw new Error("La oportunidad no está archivada");
  await db.update(leads).set({ archivedAt: null, archivedReason: null, updatedAt: new Date() })
    .where(and(eq(leads.id, lead.id), eq(leads.organizationId, input.orgId)));
  if (lead.stage === "LOST") {
    await transitionLeadStage(db, { leadId: lead.id, orgId: input.orgId, toStage: "CONTACTED", userId: input.actorUserId });
  }
  await logActivity(db, { organizationId: input.orgId, leadId: lead.id, contactId: lead.contactId, actorUserId: input.actorUserId, type: "lead_reactivated", description: "Reactivada desde Archivados" });
}
