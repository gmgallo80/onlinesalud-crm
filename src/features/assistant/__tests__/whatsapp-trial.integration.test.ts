import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import { contacts, conversations, organizations, users } from "@/db/schema";
import { DEFAULT_ASSISTANT_ORG_SETTINGS, isAssistantTestRecipient, parseAssistantOrgSettings, shouldAutoSendWhatsApp } from "../org-settings";
import * as settingsStore from "../settings-store";
import { createKnowledgeDocument, saveAssistantOrgSettings } from "../settings-store";
import { processInboundForAI } from "@/services/ai-assistant";

const { sendText, chat } = vi.hoisted(() => ({ sendText: vi.fn(async () => ({ messageId: "trial-fixture", status: "sent" })), chat: vi.fn(async () => ({ content: "Hola, soy el asistente de Opciones de Salud. ¿En qué puedo ayudarte?", provider: "test", model: "test", usage: {} })) }));
vi.mock("@/integrations/ai", async () => {
  const actual = await vi.importActual<typeof import("@/integrations/ai")>("@/integrations/ai");
  const provider = { name: "test", chat };
  return { ...actual, getAIProvider: () => provider, resolveAIProvider: () => ({ provider, available: true, reason: "fixture" }) };
});
vi.mock("@/integrations/whatsapp", () => ({ getWhatsAppClient: () => ({ sendText }) }));
const PHONE = "5491100000001";

describe("single recipient trial policy", () => {
  it("requires an explicit valid phone and never guesses a recipient", () => {
    const config = parseAssistantOrgSettings({ aiMode: "TEST_ONLY", testPhone: "+54 9 11 0000-0001" });
    expect(isAssistantTestRecipient(config, PHONE)).toBe(true);
    expect(isAssistantTestRecipient(config, "5491100000002")).toBe(false);
    for (const testPhone of ["", "abc", "123", undefined]) {
      expect(isAssistantTestRecipient(parseAssistantOrgSettings({ aiMode: "TEST_ONLY", testPhone }), PHONE)).toBe(false);
    }
    expect(isAssistantTestRecipient({ ...config, aiMode: "OFF" }, PHONE)).toBe(false);
    expect(shouldAutoSendWhatsApp("TEST_ONLY", true)).toBe(false);
    expect(shouldAutoSendWhatsApp("TEST_ONLY", true, true)).toBe(true);
    expect(shouldAutoSendWhatsApp("TEST_ONLY", false, true)).toBe(true);
  });
});

describe.runIf(isDbConfigured())("WhatsApp trial with isolated records and a fake sender", () => {
  let orgId: string;
  let contactId: string;
  let conversationId: string;
  let advisorId: string;
  const config = { ...structuredClone(DEFAULT_ASSISTANT_ORG_SETTINGS), aiMode: "TEST_ONLY" as const, testPhone: PHONE };
  beforeAll(async () => {
    const [org] = await db.insert(organizations).values({ name: "WhatsApp Trial Test", slug: `trial-${crypto.randomUUID()}` }).returning();
    orgId = org.id;
    [{ id: advisorId }] = await db.insert(users).values({ organizationId: orgId, email: `trial-${crypto.randomUUID()}@example.invalid`, fullName: "Asesor ficticio", role: "ADMIN" }).returning();
    await createKnowledgeDocument(db, { organizationId: orgId, title: "Reglas de prueba", body: "Opciones de Salud asesora en prepagas y derivación de aportes. No confirmar precios ni coberturas sin un asesor.", status: "ACTIVE" });
    [{ id: contactId }] = await db.insert(contacts).values({ organizationId: orgId, firstName: "Prueba ficticia", phone: PHONE }).returning();
    [{ id: conversationId }] = await db.insert(conversations).values({ organizationId: orgId, contactId, mode: "AI_ACTIVE" }).returning();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    sendText.mockClear();
    chat.mockClear();
    await saveAssistantOrgSettings(db, orgId, config);
    await db.update(conversations).set({ mode: "AI_ACTIVE", autoReplyBlocked: false, assignedToId: null }).where(eq(conversations.id, conversationId));
  });
  afterAll(async () => { if (orgId) await db.delete(organizations).where(eq(organizations.id, orgId)); });
  const inbound = (text = "", messageType: "image" | "text" = "image") => processInboundForAI(db, {
    organizationId: orgId, conversationId, contactId, leadId: null, inboundText: text, messageType,
  });
  it("answers only the selected number even during office hours", async () => {
    await db.update(conversations).set({ assignedToId: advisorId }).where(eq(conversations.id, conversationId));
    const alwaysOpen = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map(day => [day, { start: "00:00", end: "23:59" }]));
    await saveAssistantOrgSettings(db, orgId, { ...config, businessHours: { timezone: "America/Argentina/Buenos_Aires", days: alwaysOpen } });
    expect((await inbound("¿Cuál es el horario de atención?", "text")).replied).toBe(true);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(sendText).toHaveBeenCalledWith(expect.objectContaining({ to: PHONE }));
  });
  it("does not qualify, hand off or send to a different number", async () => {
    await saveAssistantOrgSettings(db, orgId, { ...config, testPhone: "5491100000002" });
    expect((await inbound("quiero hablar con un asesor", "text")).replied).toBe(false);
    expect(sendText).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
    const row = await db.query.conversations.findFirst({ where: eq(conversations.id, conversationId) });
    expect(row?.autoReplyBlocked).toBe(false);
  });
  it("stops if the test is disabled while generation is running", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValueOnce(config).mockResolvedValueOnce({ ...config, aiMode: "OFF" });
    expect((await inbound("¿Cuál es el horario de atención?", "text")).replied).toBe(false);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(sendText).not.toHaveBeenCalled();
  });
  it("stops if the allowed number changes during generation", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValueOnce(config).mockResolvedValueOnce({ ...config, testPhone: "5491100000002" });
    expect((await inbound("¿Cuál es el horario de atención?", "text")).replied).toBe(false);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(sendText).not.toHaveBeenCalled();
  });
  it("keeps the budget stop before model calls and sending", async () => {
    await saveAssistantOrgSettings(db, orgId, { ...config, budget: { ...config.budget, monthlyAiBudgetUsd: 0 } });
    expect((await inbound("¿Cuál es el horario de atención?", "text")).replied).toBe(false);
    expect(chat).not.toHaveBeenCalled();
    expect(sendText).not.toHaveBeenCalled();
  });
  it("respects human takeover and OFF", async () => {
    await db.update(conversations).set({ mode: "HUMAN_ACTIVE", autoReplyBlocked: true }).where(eq(conversations.id, conversationId));
    expect((await inbound()).replied).toBe(false);
    await db.update(conversations).set({ mode: "AI_ACTIVE", autoReplyBlocked: false }).where(eq(conversations.id, conversationId));
    await saveAssistantOrgSettings(db, orgId, { ...config, aiMode: "OFF" });
    expect((await inbound("hola", "text")).replied).toBe(false);
    expect(sendText).not.toHaveBeenCalled();
  });
});
