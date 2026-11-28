import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, isDbConfigured } from "@/db";
import {
  contacts,
  conversations,
  healthPlans,
  healthProviders,
  leads,
  messages,
  organizations,
} from "@/db/schema";
import { sendInboxTemplate } from "../whatsapp-contact-template";
const sendTemplate = vi.hoisted(() => vi.fn(async () => ({ status: "sent", messageId: "fake" })));
vi.mock("@/integrations/whatsapp", () => ({ getWhatsAppClient: () => ({ mode: "mock", sendTemplate }) }));

describe.runIf(isDbConfigured())("WhatsApp template sending", () => {
  let orgId: string, contactId: string, leadId: string, conversationId: string;
  beforeAll(async () => {
    const [org] = await db
      .insert(organizations)
      .values({ name: "Template test", slug: `tpl-${nanoid()}`, isDemo: true })
      .returning();
    orgId = org.id;
    const [provider] = await db
      .insert(healthProviders)
      .values({ organizationId: orgId, name: "Medifé", slug: "medife" })
      .returning();
    const [plan] = await db
      .insert(healthPlans)
      .values({ organizationId: orgId, providerId: provider.id, name: "Bronce" })
      .returning();
    const [contact] = await db
      .insert(contacts)
      .values({ organizationId: orgId, phone: "5491100000000", firstName: "Ana" })
      .returning();
    contactId = contact.id;
    const [lead] = await db
      .insert(leads)
      .values({
        organizationId: orgId,
        contactId,
        quotedProviderId: provider.id,
        quotedPlanId: plan.id,
        quotedAmount: "90000",
      })
      .returning();
    leadId = lead.id;
    const [conversation] = await db
      .insert(conversations)
      .values({ organizationId: orgId, contactId, leadId })
      .returning();
    conversationId = conversation.id;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    sendTemplate.mockClear();
  });
  afterAll(async () => {
    if (orgId) await db.delete(organizations).where(eq(organizations.id, orgId));
  });
  const input = () => ({
    orgId,
    contactId,
    leadId,
    conversationId,
    phone: "5491100000000",
    firstName: "Ana",
    lastName: null,
    commercialClassification: "LEAD" as const,
    actorUserId: null,
    key: "COTIZACION" as const,
  });

  it("does not send a template that is not approved, and records nothing", async () => {
    vi.stubEnv("WHATSAPP_TPL_COTIZACION_APPROVED", "false");
    const result = await sendInboxTemplate(db, input());
    expect(result.ok).toBe(false);
    expect(sendTemplate).not.toHaveBeenCalled();
    expect(
      await db.select().from(messages).where(eq(messages.conversationId, conversationId))
    ).toHaveLength(0);
  });

  it("sends the quote once with the opportunity values", async () => {
    vi.stubEnv("WHATSAPP_TPL_COTIZACION_APPROVED", "true");
    vi.stubEnv("WHATSAPP_TPL_COTIZACION_NAME", "cotizacion_test");
    expect((await sendInboxTemplate(db, input())).ok).toBe(true);
    expect((await sendInboxTemplate(db, input())).ok).toBe(true);
    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: "cotizacion_test" }));
    const rows = await db.select().from(messages).where(eq(messages.conversationId, conversationId));
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toContain("Medifé");
    expect(rows[0].body).toContain("Bronce");
  });
});
