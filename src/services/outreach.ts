import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import type { Database } from "@/db";
import { outreachCampaigns, outreachRecipients } from "@/db/automation";
import { contactTagAssignments } from "@/db/contact-tags";
import { contacts, conversations, leads, messages } from "@/db/schema";
import type { ActionConfig, Audience, AudienceSegment } from "@/features/automation/types";
import { logActivity } from "./activities";
import { executeAction } from "./automation";

export const MAX_CAMPAIGN_RECIPIENTS = 500;

export type OutreachChannel = "EMAIL" | "WHATSAPP" | "TASK";

/** The funnel segment an opportunity (alias l) is in. Archived won opportunities (clients) are never included. */
function segmentSql(segment: AudienceSegment): SQL {
  if (segment === "NO_RESPONSE") return sql`(l.archived_at is null and l.stage = 'LOST' and l.lost_reason = 'NO_RESPONSE')`;
  if (segment === "LOST") return sql`(l.archived_at is null and l.stage = 'LOST' and (l.lost_reason is null or l.lost_reason <> 'NO_RESPONSE'))`;
  return sql`(l.archived_at is not null and l.stage <> 'WON')`;
}

function segmentsSql(segments: AudienceSegment[]): SQL {
  return sql`(${sql.join(segments.map(segmentSql), sql` or `)})`;
}

function audienceWhere(orgId: string, a: Audience): SQL | undefined {
  const has = (tagId: string) => sql`exists (select 1 from ${contactTagAssignments} cta where cta.contact_id = ${contacts.id} and cta.organization_id = ${orgId} and cta.tag_id = ${tagId})`;
  const include = !a.include.length ? undefined : a.match === "all"
    ? and(...a.include.map(has))
    : sql`exists (select 1 from ${contactTagAssignments} cta where cta.contact_id = ${contacts.id} and cta.organization_id = ${orgId} and cta.tag_id in (${sql.join(a.include.map((t) => sql`${t}`), sql`, `)}))`;
  const exclude = a.exclude.map((t) => sql`not ${has(t)}`);
  if (a.segments?.length) {
    // Recontact: someone in those segments who isn't already back in the funnel (or a client).
    const inSegment = sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and ${segmentsSql(a.segments)})`;
    const active = sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and l.archived_at is null and l.stage <> 'LOST')`;
    return and(eq(contacts.organizationId, orgId), include, ...exclude, inSegment, sql`not ${active}`);
  }
  const withLead = a.includeArchived
    ? sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId})`
    : sql`exists (select 1 from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and l.archived_at is null)`;
  return and(eq(contacts.organizationId, orgId), include, ...exclude, withLead);
}

/** Contacts matching the audience with the opportunity each message goes to (latest, not archived unless allowed). */
export async function resolveAudience(db: Database, orgId: string, a: Audience, limit = MAX_CAMPAIGN_RECIPIENTS + 1) {
  const leadSub = a.segments?.length
    ? sql<string | null>`(select l.id from ${leads} l where l.contact_id = ${contacts.id} and l.organization_id = ${orgId} and ${segmentsSql(a.segments)} order by l.created_at desc limit 1)`
    : a.includeArchived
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
  if (!people.length) throw new Error("No hay contactos para esa audiencia");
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
  // "Respondió": the person wrote by WhatsApp after the campaign went out.
  const replied = sql<boolean>`exists (select 1 from ${messages} m inner join ${conversations} cv on cv.id = m.conversation_id
    where cv.contact_id = ${outreachRecipients.contactId} and m.direction = 'INBOUND' and m.created_at >= ${outreachRecipients.createdAt})`;
  const recipients = await db.select({
    contactId: outreachRecipients.contactId, leadId: outreachRecipients.leadId, status: outreachRecipients.status, detail: outreachRecipients.detail,
    response: outreachRecipients.response, respondedAt: outreachRecipients.respondedAt, replied,
    firstName: contacts.firstName, lastName: contacts.lastName, phone: contacts.phone,
  })
    .from(outreachRecipients).innerJoin(contacts, eq(contacts.id, outreachRecipients.contactId))
    .where(eq(outreachRecipients.campaignId, c.id)).limit(1000);
  const results = {
    replied: recipients.filter((r) => r.replied).length,
    accepted: recipients.filter((r) => r.response === "ACCEPTED").length,
    declined: recipients.filter((r) => r.response === "DECLINED").length,
  };
  return { campaign: c, recipients, results };
}

export type RecipientResponse = "ACCEPTED" | "DECLINED" | null;

/**
 * Result of the campaign for one person:
 * - ACCEPTED: the opportunity comes back to the funnel as «Recontactado» (stage Nuevo, out of Archivados)
 *   and follows the normal flow from there;
 * - DECLINED: no le interesa; nothing changes in the funnel;
 * - null: clears the mark (an opportunity already brought back stays in the funnel).
 */
export async function setRecipientResponse(db: Database, input: { orgId: string; campaignId: string; contactId: string; response: RecipientResponse; actorUserId: string | null }) {
  const [row] = await db.select({ leadId: outreachRecipients.leadId, response: outreachRecipients.response, name: outreachCampaigns.name })
    .from(outreachRecipients).innerJoin(outreachCampaigns, eq(outreachCampaigns.id, outreachRecipients.campaignId))
    .where(and(eq(outreachRecipients.campaignId, input.campaignId), eq(outreachRecipients.contactId, input.contactId), eq(outreachCampaigns.organizationId, input.orgId))).limit(1);
  if (!row) throw new Error("Contacto no encontrado en la campaña");
  if (input.response === "ACCEPTED" && row.response !== "ACCEPTED") {
    if (!row.leadId) throw new Error("El contacto no tiene una oportunidad para retomar");
    await reengageLead(db, { orgId: input.orgId, leadId: row.leadId, campaignId: input.campaignId, campaignName: row.name, actorUserId: input.actorUserId });
  }
  await db.update(outreachRecipients).set({ response: input.response, respondedAt: input.response ? new Date() : null, responseById: input.response ? input.actorUserId : null })
    .where(and(eq(outreachRecipients.campaignId, input.campaignId), eq(outreachRecipients.contactId, input.contactId)));
  return { leadId: row.leadId };
}

async function reengageLead(db: Database, input: { orgId: string; leadId: string; campaignId: string; campaignName: string; actorUserId: string | null }) {
  const lead = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)) });
  if (!lead) throw new Error("Oportunidad no encontrada");
  const now = new Date();
  await db.update(leads).set({ archivedAt: null, archivedReason: null, reengagedAt: now, reengagedCampaignId: input.campaignId, lastContactAt: now, updatedAt: now })
    .where(eq(leads.id, lead.id));
  if (lead.stage !== "NEW") {
    const { transitionLeadStage } = await import("./pipeline");
    await transitionLeadStage(db, { leadId: lead.id, orgId: input.orgId, toStage: "NEW", userId: input.actorUserId });
  }
  await logActivity(db, {
    organizationId: input.orgId, leadId: lead.id, contactId: lead.contactId, actorUserId: input.actorUserId,
    type: "lead_reengaged", description: `Recontactado por la campaña «${input.campaignName}»`,
  });
}


