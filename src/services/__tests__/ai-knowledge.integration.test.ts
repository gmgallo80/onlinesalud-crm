import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, isDbConfigured } from "@/db";
import { contacts, conversations, knowledgeDocuments, messages, organizations } from "@/db/schema";
import { createKnowledgeDocument, saveAssistantOrgSettings } from "@/features/assistant/settings-store";
import { DEFAULT_ASSISTANT_ORG_SETTINGS } from "@/features/assistant/org-settings";
import { processInboundForAI } from "../ai-assistant";

const { chat } = vi.hoisted(()=>({chat:vi.fn(async () => ({content:"Respuesta institucional",model:"test",provider:"test"}))}));
vi.mock("@/integrations/ai", async importOriginal => ({
  ...await importOriginal<typeof import("@/integrations/ai")>(),
  getAIProvider:()=>({name:"test",chat}),
  resolveAIProvider:()=>({provider:{name:"test",chat},available:true,reason:"test"}),
}));
vi.mock("@/integrations/whatsapp",()=>({getWhatsAppClient:()=>{throw new Error("Outbound must never run in these tests");}}));

describe.runIf(isDbConfigured())("production generation uses knowledge",()=>{
  let orgId:string, contactId:string, conversationId:string;
  beforeAll(async()=>{
    const [org] = await db.insert(organizations).values({name:"AI Knowledge Test",slug:`aik-${nanoid(8)}`,isDemo:true}).returning();
    orgId=org.id;
    const [contact] = await db.insert(contacts).values({organizationId:orgId,firstName:"Test",phone:"5491100000000"}).returning();
    contactId=contact.id;
    const [conversation] = await db.insert(conversations).values({organizationId:orgId,contactId,isDemo:true}).returning();
    conversationId=conversation.id;
    await createKnowledgeDocument(db,{organizationId:orgId,title:"Institucional",body:"POLICY_FULL_END: no prometer plazos.",status:"ACTIVE"});
    await db.insert(messages).values(Array.from({length:25},(_,i)=>({organizationId:orgId,conversationId,direction:"INBOUND" as const,senderType:"CONTACT" as const,body:`mensaje ${i}`,createdAt:new Date(Date.now()-(25-i)*1000)})));
  });
  afterAll(async()=>{if(orgId) await db.delete(organizations).where(eq(organizations.id,orgId));});
  const run = ()=>processInboundForAI(db,{organizationId:orgId,contactId,conversationId,leadId:null,inboundText:"¿Cómo trabaja Opciones de Salud?"});
  it("OFF never calls the model",async()=>{
    await run();
    expect(chat).not.toHaveBeenCalled();
  });
  it("includes complete policies and most recent chronological history",async()=>{
    await saveAssistantOrgSettings(db,orgId,{...DEFAULT_ASSISTANT_ORG_SETTINGS,aiMode:"SUGGESTIONS"});
    await run();
    expect(chat).toHaveBeenCalledTimes(1);
    const request = chat.mock.calls[0] as unknown as [{messages:Array<{content:string}>}];
    expect(request[0].messages[0].content).toContain("POLICY_FULL_END: no prometer plazos.");
    expect(request[0].messages[1].content).toBe("mensaje 5");
    expect(request[0].messages[20].content).toBe("mensaje 24");
  });
  it("hands off without model generation when no active knowledge remains",async()=>{
    chat.mockClear();
    await db.update(knowledgeDocuments).set({status:"ARCHIVED"}).where(eq(knowledgeDocuments.organizationId,orgId));
    await run();
    expect(chat).not.toHaveBeenCalled();
    const [conversation] = await db.select().from(conversations).where(eq(conversations.id,conversationId));
    expect(conversation.needsHuman).toBe(true);
    expect(conversation.autoReplyBlocked).toBe(true);
  });
});
