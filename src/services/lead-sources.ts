import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";

import type { Database, DbClient } from "@/db";
import { leads, settings, users } from "@/db/schema";
import { familyFromAges } from "@/features/leads/family-group";
import { slugSourceKey, type InboundLead } from "@/features/lead-sources/inbound";
import { createLeadFromForm } from "./leads";
import { logActivity } from "./activities";

export const LEAD_SOURCES_KEY = "lead_sources";

export type LeadSource = { key: string; name: string; token: string; sellerId: string | null; active: boolean };

export async function listLeadSources(db: DbClient, orgId: string): Promise<LeadSource[]> {
  const [row] = await db.select({ value: settings.value }).from(settings)
    .where(and(eq(settings.organizationId, orgId), eq(settings.key, LEAD_SOURCES_KEY))).limit(1);
  const list = Array.isArray(row?.value?.sources) ? (row!.value.sources as unknown[]) : [];
  return list.flatMap((s) => {
    if (!s || typeof s !== "object") return [];
    const o = s as Record<string, unknown>;
    if (typeof o.key !== "string" || typeof o.token !== "string") return [];
    return [{ key: o.key, name: typeof o.name === "string" ? o.name : o.key, token: o.token, sellerId: typeof o.sellerId === "string" ? o.sellerId : null, active: o.active !== false }];
  });
}

async function saveAll(db: DbClient, orgId: string, sources: LeadSource[]) {
  const value = { sources };
  await db.insert(settings).values({ organizationId: orgId, key: LEAD_SOURCES_KEY, value })
    .onConflictDoUpdate({ target: [settings.organizationId, settings.key], set: { value, updatedAt: new Date() } });
}

const newToken = () => randomBytes(24).toString("base64url");

export async function upsertLeadSource(db: DbClient, orgId: string, input: { key?: string | null; name: string; sellerId: string | null; active: boolean; rotate?: boolean }) {
  const name = input.name.trim().slice(0, 60);
  if (!name) throw new Error("El nombre es obligatorio");
  if (input.sellerId) {
    const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, input.sellerId), eq(users.organizationId, orgId))).limit(1);
    if (!u) throw new Error("Vendedor no válido");
  }
  const all = await listLeadSources(db, orgId);
  if (input.key) {
    const s = all.find((x) => x.key === input.key);
    if (!s) throw new Error("Fuente no encontrada");
    s.name = name;
    s.sellerId = input.sellerId;
    s.active = input.active;
    if (input.rotate) s.token = newToken();
  } else {
    const key = slugSourceKey(name);
    if (!key) throw new Error("Nombre inválido");
    if (all.some((x) => x.key === key)) throw new Error("Ya existe una fuente con ese nombre");
    all.push({ key, name, token: newToken(), sellerId: input.sellerId, active: input.active });
  }
  await saveAll(db, orgId, all);
}

export async function deleteLeadSource(db: DbClient, orgId: string, key: string) {
  const all = await listLeadSources(db, orgId);
  await saveAll(db, orgId, all.filter((s) => s.key !== key));
}

export function tokenMatches(expected: string, given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Creates the opportunity (contact deduped by phone) and assigns the source's default seller. */
export async function ingestLead(db: Database, orgId: string, source: LeadSource, lead: InboundLead) {
  const observations = [lead.comments, lead.externalId ? `Pedido ${source.name}: ${lead.externalId}` : null].filter(Boolean).join("\n") || null;
  const result = await createLeadFromForm(db, orgId, {
    firstName: lead.firstName,
    lastName: lead.lastName,
    phone: lead.phone,
    email: lead.email,
    familyGroup: lead.ages.length ? familyFromAges(lead.ages) : null,
    incomeType: lead.incomeType,
    zone: lead.zone,
    interestedProvider: lead.provider,
    observations,
    source: source.key,
  });
  if (source.sellerId) {
    await db.update(leads).set({ assignedToId: source.sellerId, updatedAt: new Date() })
      .where(and(eq(leads.id, result.leadId), eq(leads.organizationId, orgId)));
    await logActivity(db, { organizationId: orgId, leadId: result.leadId, contactId: result.contactId, type: "lead_assigned", description: `Asignada automáticamente (fuente ${source.name})` });
  }
  return result;
}
