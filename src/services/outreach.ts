import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { outreachCampaigns, outreachRecipients } from "@/db/automation";
import { contactTagAssignments } from "@/db/contact-tags";
import { contacts, leads } from "@/db/schema";
import type { ActionConfig, Audience } from "@/features/automation/types";
import { executeAction } from "./automation";

export const MAX_CAMPAIGN_RECIPIENTS = 500;

export type OutreachChannel = "EMAIL" | "WHATSAPP" | "TASK";

function audienceWhere(orgId: string, a: Audience): SQL | undefined {
  const has = (tagId: string) => sql`exists (select 1 from ${contactTagAssignments} cta where cta.contact_id = ${contacts.id} and cta.organization_id = ${orgId} and cta.tag_id = ${tagId})`;
  const include = a.match === "all"
    ? and(...a.include.map(has))
    : sql`exists (select 1 from ${contactTagAssignments} cta where cta.contact_id = ${contacts.id} and cta.organization_id = ${orgId} and cta.tag_id in (${sql.join(a.include.map((t) => sql`${t}`), sql`, `)}))`;
  const exclude = a.exclude.map((t) => sql`not ${has(t)}`);
  const withLead = a.includeArchived
    ? sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId})`
    : sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and l.archived_at is null)`;
  return and(eq(contacts.organizationId, orgId), include, ...exclude, withLead);
}

/** Contacts matching the audience with the opportunity each message goes to (latest, not archived unless allowed). */
export async function resolveAudience(db: Database, orgId: string, a: Audience, limit = MAX_CAMPAIGN_RECIPIENTS + 1) {
  const leadSub = a.includeArchived
    ? sql<string | null>`(select l.id from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} order by l.created_at desc limit 1)`
    : sql<string | null>`(select l.id from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and l.archived_at is null order by l.created_at desc limit 1)`;
  return db.select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, phone: contacts.phone, email: contacts.email, leadId: leadSub })
    .from(contacts).where(audienceWhere(orgId, a)).orderBy(desc(contacts.createdAt)).limit(limit);
}

export async function countAudience(db: Database, orgId: string, a: Audience) {
  const [row] = await db.select({
    total: sql<number>`count(*)::int`,
    withEmail: sql<number>`count(*) filter (where ${contacts.email} is not null and ${contacts.email} <> '')::int`,
  }).from(contacts).where(audienceWhere(orgId, a));
  return { total: Number(row?.total ?? 0), withEmail: Number(row?.withEmail ?? 0) };
}

/** Sends (or creates tasks) to every contact of the audience, recording the result of each one. */
export async function runCampaign(db: Database, input: {
  orgId: string; actorUserId: string | null; name: string; channel: OutreachChannel; audience: Audience; action: ActionConfig;
}) {
  const people = await resolveAudience(db, input.orgId, input.audience);
  if (!people.length) throw new Error("No hay contactos con esas etiquetas");
  if (people.length > MAX_CAMPAIGN_RECIPIENTS) throw new Error(`La campaña supera ${MAX_CAMPAIGN_RECIPIENTS} contactos; achicá la audiencia con más etiquetas`);
  const [campaign] = await db.insert(outreachCampaigns).values({
    organizationId: input.orgId, name: input.name.trim().slice(0, 120) || "Campaña", channel: input.channel,
    audience: input.audience as unknown as Record<string, unknown>, config: input.action as unknown as Record<string, unknown>,
    recipients: people.length, createdById: input.actorUserId,
  }).returning({ id: outreachCampaigns.id });
  let sent = 0, failed = 0, skipped = 0;
  for (const p of people) {
    let status: "SENT" | "MOCK" | "FAILED" | "SKIPPED" = "SENT";
    let detail: string | null = null;
    try {
      const [s, d] = await executeAction(db, input.orgId, input.action, { contactId: p.id, leadId: p.leadId });
      status = s === "OK" ? (d === "Modo prueba" ? "MOCK" : "SENT") : s === "SKIPPED" ? "SKIPPED" : "FAILED";
      detail = d;
    } catch (err) {
      status = "FAILED";
      detail = err instanceof Error ? err.message : "Error";
    }
    if (status === "SENT" || status === "MOCK") sent++;
    else if (status === "FAILED") failed++;
    else skipped++;
    await db.insert(outreachRecipients).values({ campaignId: campaign.id, contactId: p.id, leadId: p.leadId, status, detail: detail?.slice(0, 300) ?? null }).onConflictDoNothing();
  }
  await db.update(outreachCampaigns).set({ sent, failed, skipped, status: failed && !sent ? "FAILED" : failed || skipped ? "PARTIAL" : "SENT" })
    .where(eq(outreachCampaigns.id, campaign.id));
  return { id: campaign.id, recipients: people.length, sent, failed, skipped };
}

export async function listCampaigns(db: Database, orgId: string) {
  return db.select().from(outreachCampaigns).where(eq(outreachCampaigns.organizationId, orgId)).orderBy(desc(outreachCampaigns.createdAt)).limit(100);
}

export async function getCampaign(db: Database, orgId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [c] = await db.select().from(outreachCampaigns).where(and(eq(outreachCampaigns.id, id), eq(outreachCampaigns.organizationId, orgId))).limit(1);
  if (!c) return null;
  const recipients = await db.select({ contactId: outreachRecipients.contactId, leadId: outreachRecipients.leadId, status: outreachRecipients.status, detail: outreachRecipients.detail, firstName: contacts.firstName, lastName: contacts.lastName, phone: contacts.phone })
    .from(outreachRecipients).innerJoin(contacts, eq(contacts.id, outreachRecipients.contactId))
    .where(eq(outreachRecipients.campaignId, c.id)).limit(1000);
  return { campaign: c, recipients };
}


