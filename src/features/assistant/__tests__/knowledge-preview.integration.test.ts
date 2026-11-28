import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, isDbConfigured } from "@/db";
import { aiModelPricing, assistantRuns, organizations, users } from "@/db/schema";
import type { SessionUser } from "@/lib/auth/types";
import { runKnowledgePreview } from "../knowledge-preview";
import { createKnowledgeDocument, saveAssistantOrgSettings } from "../settings-store";
import { DEFAULT_ASSISTANT_ORG_SETTINGS } from "../org-settings";

describe.runIf(isDbConfigured())("knowledge preview with PostgreSQL and fake provider", () => {
  const suffix = nanoid(8);
  const model = `preview-test-${suffix}`;
  let actor: SessionUser;
  const chat = vi.fn(async () => ({content:"Respuesta de prueba",model,provider:"test",usage:{promptTokens:100,completionTokens:20}}));
  const ai = {name:"test",chat};
  const config = structuredClone(DEFAULT_ASSISTANT_ORG_SETTINGS);

  beforeAll(async () => {
    const [org] = await db.insert(organizations).values({name:"Preview Test",slug:`preview-${suffix}`,isDemo:true}).returning();
    const [user] = await db.insert(users).values({organizationId:org.id,email:`${suffix}@example.invalid`,fullName:"Test",role:"ADMIN"}).returning();
    actor = {id:user.id,email:user.email,fullName:user.fullName,role:"ADMIN",organizationId:org.id,organizationSlug:org.slug};
    await createKnowledgeDocument(db,{organizationId:org.id,title:"Reglas",body:"La cotización es sin cargo. No confirmar precios ni coberturas.",status:"ACTIVE"});
    await createKnowledgeDocument(db,{organizationId:org.id,title:"Pendiente",body:"DRAFT_NOT_ALLOWED",status:"DRAFT"});
    await db.insert(aiModelPricing).values({provider:"test",model,inputUsdPer1M:"1",outputUsdPer1M:"2",effectiveFrom:new Date(0)});
  });

  afterAll(async () => {
    if (actor) await db.delete(organizations).where(eq(organizations.id,actor.organizationId));
    await db.delete(aiModelPricing).where(eq(aiModelPricing.model,model));
  });

  it("requires current DB role, active user and matching organization", async () => {
    await expect(runKnowledgePreview(db,{...actor,role:"AGENT"},"hola",ai,model)).rejects.toThrow(/permiso/);
    await db.update(users).set({role:"AGENT"}).where(eq(users.id,actor.id));
    await expect(runKnowledgePreview(db,actor,"hola",ai,model)).rejects.toThrow(/permiso/);
    await db.update(users).set({role:"ADMIN",isActive:false}).where(eq(users.id,actor.id));
    await expect(runKnowledgePreview(db,actor,"hola",ai,model)).rejects.toThrow(/disponible/);
    await db.update(users).set({isActive:true}).where(eq(users.id,actor.id));
    await expect(runKnowledgePreview(db,{...actor,organizationId:"00000000-0000-0000-0000-000000000099"},"hola",ai,model)).rejects.toThrow(/disponible/);
    expect(chat).not.toHaveBeenCalled();
  });

  it("rejects active mode, missing pricing and exhausted budget before any model call", async () => {
    await saveAssistantOrgSettings(db,actor.organizationId,{...config,aiMode:"SUGGESTIONS"});
    await expect(runKnowledgePreview(db,actor,"hola",ai,model)).rejects.toThrow(/OFF/);
    await saveAssistantOrgSettings(db,actor.organizationId,config);
    await expect(runKnowledgePreview(db,actor,"hola",ai,"unknown")).rejects.toThrow(/tarifa/);
    await saveAssistantOrgSettings(db,actor.organizationId,{...config,budget:{...config.budget,monthlyAiBudgetUsd:0}});
    await expect(runKnowledgePreview(db,actor,"hola",ai,model)).rejects.toThrow(/presupuesto/);
    await saveAssistantOrgSettings(db,actor.organizationId,config);
    expect(chat).not.toHaveBeenCalled();
  });

  it("sends complete active policies and audits cost without storing sample text", async () => {
    const result = await runKnowledgePreview(db,actor,"consulta ficticia",ai,model);
    const request = chat.mock.calls[0] as unknown as [{messages:Array<{content:string}>}];
    expect(request[0].messages[0].content).toContain("No confirmar precios ni coberturas.");
    expect(request[0].messages[0].content).not.toContain("DRAFT_NOT_ALLOWED");
    const [row] = await db.select().from(assistantRuns).where(eq(assistantRuns.id,result.runId));
    expect(row.status).toBe("SUCCEEDED");
    expect(Number(row.estimatedCostUsd)).toBe(0.00014);
    expect(row.conversationId).toBeNull();
    expect(JSON.stringify(row.metadata)).not.toContain("consulta ficticia");
  });

  it("records failed attempts and never exposes provider details", async () => {
    chat.mockRejectedValueOnce(new Error("secret upstream detail"));
    await expect(runKnowledgePreview(db,actor,"hola",ai,model)).rejects.toThrow("No se pudo obtener la respuesta.");
    const rows = await db.select().from(assistantRuns).where(eq(assistantRuns.organizationId,actor.organizationId));
    const failed = rows.find(row=>row.status === "FAILED")!;
    expect(failed.error).toBe("knowledge_preview_failed");
    expect(Number(failed.estimatedCostUsd)).toBeGreaterThan(0);
  });

  it("serializes concurrent requests so the daily quota cannot be exceeded", async () => {
    chat.mockClear();
    const before = await db.select().from(assistantRuns).where(eq(assistantRuns.organizationId,actor.organizationId));
    const results = await Promise.allSettled(Array.from({length:51},()=>runKnowledgePreview(db,actor,"hola",ai,model)));
    expect(results.filter(r=>r.status === "fulfilled")).toHaveLength(50 - before.length);
    expect(chat).toHaveBeenCalledTimes(50 - before.length);
    const rows = await db.select().from(assistantRuns).where(eq(assistantRuns.organizationId,actor.organizationId));
    expect(rows).toHaveLength(50);
  });
});
