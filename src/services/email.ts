import { and, asc, desc, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import {
  contacts,
  emailMessages,
  emailTemplates,
  healthPlans,
  healthProviders,
  leads,
  organizations,
  users,
} from "@/db/schema";
import { DEFAULT_EMAIL_TEMPLATES } from "@/features/email/default-templates";
import {
  isValidEmailAddress,
  renderTemplate,
  textToHtml,
  type EmailTemplateValues,
} from "@/features/email/render";
import { getEmailClient, type EmailClient } from "@/integrations/email";
import { env } from "@/lib/env";
import { formatMoneyArs } from "@/lib/money";
import { logActivity } from "./activities";

export class EmailError extends Error {
  constructor(
    readonly code: "NO_EMAIL" | "INVALID_EMAIL" | "EMPTY" | "NOT_FOUND" | "TEMPLATE_NOT_FOUND",
    message: string
  ) {
    super(message);
  }
}

/** Creates the default templates the first time an organization opens them. */
export async function ensureDefaultEmailTemplates(db: DbClient, orgId: string): Promise<void> {
  const existing = await db
    .select({ key: emailTemplates.key })
    .from(emailTemplates)
    .where(eq(emailTemplates.organizationId, orgId));
  const have = new Set(existing.map((t) => t.key));
  const missing = DEFAULT_EMAIL_TEMPLATES.filter((t) => !have.has(t.key));
  if (existing.length > 0 || missing.length === 0) return;
  await db
    .insert(emailTemplates)
    .values(missing.map((t) => ({ organizationId: orgId, key: t.key, name: t.name, subject: t.subject, body: t.body })))
    .onConflictDoNothing();
}

export async function listEmailTemplates(db: DbClient, orgId: string, opts: { activeOnly?: boolean } = {}) {
  await ensureDefaultEmailTemplates(db, orgId);
  const rows = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.organizationId, orgId))
    .orderBy(asc(emailTemplates.name));
  return opts.activeOnly ? rows.filter((t) => t.isActive) : rows;
}

export function slugifyTemplateKey(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "plantilla"
  );
}

export async function saveEmailTemplate(
  db: DbClient,
  input: {
    orgId: string;
    actorUserId: string | null;
    id?: string | null;
    name: string;
    subject: string;
    body: string;
    isActive: boolean;
  }
) {
  const name = input.name.trim().slice(0, 120);
  const subject = input.subject.trim().slice(0, 200);
  const body = input.body.trim().slice(0, 20000);
  if (!name || !subject || !body) throw new EmailError("EMPTY", "Completá nombre, asunto y texto.");
  const now = new Date();
  if (input.id) {
    const [row] = await db
      .update(emailTemplates)
      .set({ name, subject, body, isActive: input.isActive, updatedById: input.actorUserId, updatedAt: now })
      .where(and(eq(emailTemplates.id, input.id), eq(emailTemplates.organizationId, input.orgId)))
      .returning();
    if (!row) throw new EmailError("TEMPLATE_NOT_FOUND", "Plantilla no encontrada.");
    return row;
  }
  let key = slugifyTemplateKey(name);
  const taken = new Set(
    (await db.select({ key: emailTemplates.key }).from(emailTemplates).where(eq(emailTemplates.organizationId, input.orgId))).map((t) => t.key)
  );
  for (let i = 2; taken.has(key); i++) key = `${slugifyTemplateKey(name)}-${i}`;
  const [row] = await db
    .insert(emailTemplates)
    .values({ organizationId: input.orgId, key, name, subject, body, isActive: input.isActive, updatedById: input.actorUserId })
    .returning();
  return row;
}

/** Values for {{variables}} from the opportunity, its contact and the seller. */
export async function loadEmailValuesForLead(
  db: DbClient,
  input: { orgId: string; leadId: string; actorUserId: string | null }
): Promise<{ values: EmailTemplateValues; toAddress: string | null; contactId: string; sellerEmail: string | null }> {
  const [row] = await db
    .select({
      contactId: leads.contactId,
      assignedToId: leads.assignedToId,
      quotedAmount: leads.quotedAmount,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      email: contacts.email,
      provider: healthProviders.name,
      plan: healthPlans.name,
      orgName: organizations.name,
    })
    .from(leads)
    .innerJoin(contacts, eq(contacts.id, leads.contactId))
    .innerJoin(organizations, eq(organizations.id, leads.organizationId))
    .leftJoin(healthProviders, eq(healthProviders.id, leads.quotedProviderId))
    .leftJoin(healthPlans, eq(healthPlans.id, leads.quotedPlanId))
    .where(and(eq(leads.id, input.leadId), eq(leads.organizationId, input.orgId)))
    .limit(1);
  if (!row) throw new EmailError("NOT_FOUND", "Oportunidad no encontrada.");

  const sellerId = input.actorUserId ?? row.assignedToId;
  const [seller] = sellerId
    ? await db
        .select({ fullName: users.fullName, email: users.email, phone: users.phone })
        .from(users)
        .where(and(eq(users.id, sellerId), eq(users.organizationId, input.orgId)))
        .limit(1)
    : [];

  return {
    contactId: row.contactId,
    toAddress: row.email,
    sellerEmail: seller?.email ?? null,
    values: {
      nombre: row.firstName,
      apellido: row.lastName,
      prepaga: row.provider,
      plan: row.plan,
      valor: row.quotedAmount != null ? formatMoneyArs(row.quotedAmount) : null,
      vendedor: seller?.fullName,
      vendedor_email: seller?.email,
      vendedor_telefono: seller?.phone,
      empresa: row.orgName,
    },
  };
}

export type SendLeadEmailResult = {
  id: string;
  status: "SENT" | "FAILED" | "MOCK";
  error: string | null;
  missing: string[];
};

/**
 * Renders and sends one email for an opportunity, recording it in
 * `email_messages` and `activities`. The caller has already checked access.
 */
export async function sendLeadEmail(
  db: DbClient,
  input: {
    orgId: string;
    leadId: string;
    actorUserId: string | null;
    templateId?: string | null;
    subject: string;
    body: string;
    /** Override recipient (defaults to the contact email). */
    to?: string | null;
    client?: EmailClient;
  }
): Promise<SendLeadEmailResult> {
  const ctx = await loadEmailValuesForLead(db, input);
  const to = (input.to ?? ctx.toAddress)?.trim() ?? "";
  if (!to) throw new EmailError("NO_EMAIL", "El contacto no tiene email cargado.");
  if (!isValidEmailAddress(to)) throw new EmailError("INVALID_EMAIL", "El email del contacto no es válido.");

  const subject = renderTemplate(input.subject, ctx.values);
  const body = renderTemplate(input.body, ctx.values);
  if (!subject.text.trim() || !body.text.trim()) throw new EmailError("EMPTY", "El asunto y el texto no pueden estar vacíos.");

  const client = input.client ?? getEmailClient();
  const result = await client.send({
    to,
    subject: subject.text.trim().slice(0, 200),
    text: body.text,
    html: textToHtml(body.text),
    replyTo: env.EMAIL_REPLY_TO || ctx.sellerEmail,
  });

  const status = result.status === "sent" ? "SENT" : result.status === "mock" ? "MOCK" : "FAILED";
  const error = result.status === "failed" ? result.error : null;
  const [saved] = await db
    .insert(emailMessages)
    .values({
      organizationId: input.orgId,
      leadId: input.leadId,
      contactId: ctx.contactId,
      templateId: input.templateId ?? null,
      toAddress: to,
      subject: subject.text.trim().slice(0, 200),
      body: body.text,
      status,
      providerMessageId: result.status === "sent" ? result.messageId : null,
      error,
      sentById: input.actorUserId,
    })
    .returning({ id: emailMessages.id });

  await logActivity(db, {
    organizationId: input.orgId,
    leadId: input.leadId,
    contactId: ctx.contactId,
    actorUserId: input.actorUserId,
    type: status === "FAILED" ? "email_failed" : "email_sent",
    description:
      status === "FAILED"
        ? `Email no enviado: ${error}`
        : status === "MOCK"
          ? `Email registrado en modo prueba: «${subject.text.trim()}»`
          : `Email enviado: «${subject.text.trim()}»`,
    metadata: { emailMessageId: saved.id, templateId: input.templateId ?? null, status },
  });

  if (status !== "FAILED") {
    await db
      .update(leads)
      .set({ lastContactAt: new Date(), updatedAt: new Date() })
      .where(eq(leads.id, input.leadId));
  }

  return { id: saved.id, status, error, missing: [...new Set([...subject.missing, ...body.missing])] };
}

export async function listLeadEmails(db: DbClient, orgId: string, leadId: string) {
  return db
    .select({
      id: emailMessages.id,
      toAddress: emailMessages.toAddress,
      subject: emailMessages.subject,
      status: emailMessages.status,
      error: emailMessages.error,
      createdAt: emailMessages.createdAt,
      sentByName: users.fullName,
    })
    .from(emailMessages)
    .leftJoin(users, eq(users.id, emailMessages.sentById))
    .where(and(eq(emailMessages.organizationId, orgId), eq(emailMessages.leadId, leadId)))
    .orderBy(desc(emailMessages.createdAt))
    .limit(50);
}
