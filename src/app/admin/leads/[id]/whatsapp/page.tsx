import { and, eq } from "drizzle-orm";
import { redirect, notFound } from "next/navigation";

import { db, isDbConfigured } from "@/db";
import { contacts, leads } from "@/db/schema";
import { canViewLead } from "@/lib/auth/policies";
import { requireAuth } from "@/lib/auth/require-auth";
import { resolveDbUserId } from "@/lib/auth/resolve-user";
import { getDefaultOrganizationId } from "@/lib/org";
import {
  buildInboxConversationUrl,
  ensureWhatsAppConversationForLead,
} from "@/services/whatsapp-conversation";

interface LeadWhatsAppPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Lead → CRM Inbox bridge.
 * Ensures a WhatsApp conversation for the lead contact, then deep-links the inbox.
 * Never opens wa.me / WhatsApp Web.
 */
export default async function LeadWhatsAppPage({
  params,
}: LeadWhatsAppPageProps) {
  const session = await requireAuth();
  const { id: leadId } = await params;
  const orgId = await getDefaultOrganizationId();
  const dbUserId = await resolveDbUserId(session);

  if (!isDbConfigured()) {
    redirect(`/admin/leads/${leadId}?wa=db`);
  }

  const [row] = await db
    .select({
      leadId: leads.id,
      assignedToId: leads.assignedToId,
      contactId: leads.contactId,
      phone: contacts.phone,
    })
    .from(leads)
    .innerJoin(contacts, eq(leads.contactId, contacts.id))
    .where(and(eq(leads.id, leadId), eq(leads.organizationId, orgId)))
    .limit(1);

  if (!row || !canViewLead(session, row, dbUserId)) {
    notFound();
  }

  const result = await ensureWhatsAppConversationForLead(db, {
    orgId,
    leadId: row.leadId,
    contactId: row.contactId,
    phone: row.phone,
  });

  if (!result.ok) {
    redirect(`/admin/leads/${leadId}?wa=invalid_phone`);
  }

  redirect(buildInboxConversationUrl(result.conversationId));
}
