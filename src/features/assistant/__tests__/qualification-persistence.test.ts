/**
 * Quote qualification — productive persistence + simulator parity.
 * No real WhatsApp; transport mocked when touching processInboundForAI.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  advanceQuoteQualification,
  emptySimulationSession,
  extractQualificationHints,
  mergeExtractionByConfidence,
  runAssistantSimulation,
  shouldAutoSendWhatsApp,
  DEFAULT_ASSISTANT_ORG_SETTINGS,
} from "@/features/assistant";
import type { CommercialExtraction, CrmFieldConfidenceMap } from "@/features/assistant/extraction";
import { processQuoteQualificationTurn } from "@/features/assistant/qualification-runtime";
import {
  QUALIFICATION_EXTRACT_KIND,
  type StoredQualificationPayload,
} from "@/features/assistant/qualification-store";
import * as settingsStore from "@/features/assistant/settings-store";
import {
  assistantRuns,
  assistantSuggestions,
  conversationSummaries,
  conversations,
  tasks,
} from "@/db/schema";
import { processInboundForAI } from "@/services/ai-assistant";

vi.mock("@/integrations/whatsapp", () => ({
  getWhatsAppClient: () => ({
    sendText: vi.fn(async () => {
      throw new Error("REAL_WHATSAPP_FORBIDDEN_IN_TEST");
    }),
  }),
}));

type ConvRow = {
  id: string;
  mode: string;
  autoReplyBlocked: boolean;
  assignedToId: string | null;
  awaitingField: string | null;
  needsHuman: boolean;
  needsHumanReason: string | null;
  needsHumanPriority: string | null;
  updatedAt?: Date;
};

type SummaryRow = {
  id: string;
  conversationId: string;
  summary: string;
  extractedData: StoredQualificationPayload | Record<string, unknown>;
  confidence: string;
  createdAt: Date;
};

type TaskRow = {
  id: string;
  organizationId: string;
  leadId: string | null;
  type: string;
  status: string;
  priority: string;
  source: string;
  title: string;
  notes: string | null;
};

function createMemoryCrm(seed?: { conversation?: Partial<ConvRow> }) {
  const conversation: ConvRow = {
    id: "conv-1",
    mode: "AI_ACTIVE",
    autoReplyBlocked: false,
    assignedToId: null,
    awaitingField: null,
    needsHuman: false,
    needsHumanReason: null,
    needsHumanPriority: null,
    ...seed?.conversation,
  };
  const summaries: SummaryRow[] = [];
  const taskRows: TaskRow[] = [];
  const runs: unknown[] = [];
  const suggestions: unknown[] = [];
  let idSeq = 1;

  const kindOf = (tbl: unknown): string => {
    if (tbl === conversations) return "conversations";
    if (tbl === conversationSummaries) return "conversation_summaries";
    if (tbl === tasks) return "tasks";
    if (tbl === assistantRuns) return "assistant_runs";
    if (tbl === assistantSuggestions) return "assistant_suggestions";
    return "other";
  };

  const db = {
    select: () => ({
      from: (tbl: unknown) => {
        const name = kindOf(tbl);
        return {
          where: () => ({
            orderBy: () => ({
              limit: async (n: number) => {
                if (name === "conversation_summaries") {
                  return [...summaries]
                    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                    .slice(0, n);
                }
                if (name === "tasks") {
                  return taskRows
                    .filter(
                      (t) =>
                        t.status === "PENDING" &&
                        t.source === "AI" &&
                        t.type === "QUOTE"
                    )
                    .slice(0, n);
                }
                return [];
              },
            }),
            limit: async (n: number) => {
              if (name === "conversations") return [conversation].slice(0, n);
              if (name === "tasks") {
                return taskRows
                  .filter(
                    (t) =>
                      t.status === "PENDING" &&
                      t.source === "AI" &&
                      t.type === "QUOTE"
                  )
                  .slice(0, n);
              }
              return [];
            },
            then: (resolve: (v: unknown) => unknown) => {
              if (name === "tasks") {
                return Promise.resolve(
                  taskRows.filter(
                    (t) =>
                      t.status === "PENDING" &&
                      t.source === "AI" &&
                      t.type === "QUOTE"
                  )
                ).then(resolve);
              }
              return Promise.resolve([]).then(resolve);
            },
          }),
        };
      },
    }),
    insert: (tbl: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        const name = kindOf(tbl);
        if (name === "conversation_summaries") {
          const row: SummaryRow = {
            id: `sum-${idSeq++}`,
            conversationId: String(vals.conversationId),
            summary: String(vals.summary ?? ""),
            extractedData: (vals.extractedData ??
              {}) as StoredQualificationPayload,
            confidence: String(vals.confidence ?? "0.5"),
            createdAt: new Date(),
          };
          summaries.push(row);
          return {
            returning: async () => [{ id: row.id }],
            then: (r: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(r),
          };
        }
        if (name === "tasks") {
          const row: TaskRow = {
            id: `task-${idSeq++}`,
            organizationId: String(vals.organizationId),
            leadId: (vals.leadId as string) ?? null,
            type: String(vals.type),
            status: String(vals.status ?? "PENDING"),
            priority: String(vals.priority ?? "MEDIUM"),
            source: String(vals.source ?? "AI"),
            title: String(vals.title),
            notes: (vals.notes as string) ?? null,
          };
          taskRows.push(row);
          return {
            then: (r: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(r),
          };
        }
        if (name === "assistant_runs") {
          runs.push(vals);
          return {
            then: (r: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(r),
          };
        }
        if (name === "assistant_suggestions") {
          suggestions.push(vals);
          return {
            then: (r: (v: unknown) => unknown) =>
              Promise.resolve(undefined).then(r),
          };
        }
        // activities / other
        return {
          returning: async () => [{ id: `act-${idSeq++}` }],
          then: (r: (v: unknown) => unknown) =>
            Promise.resolve(undefined).then(r),
        };
      },
    }),
    update: (tbl: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: async () => {
          const name = kindOf(tbl);
          if (name === "conversations") {
            Object.assign(conversation, vals);
          }
          if (name === "conversation_summaries") {
            const target =
              summaries.find(
                (s) =>
                  (s.extractedData as StoredQualificationPayload)?.kind ===
                  QUALIFICATION_EXTRACT_KIND
              ) ?? summaries[summaries.length - 1];
            if (target) {
              if (vals.extractedData) {
                target.extractedData =
                  vals.extractedData as StoredQualificationPayload;
              }
              if (vals.summary) target.summary = String(vals.summary);
              if (vals.confidence) target.confidence = String(vals.confidence);
            }
          }
          return [];
        },
      }),
    }),
    query: {
      contacts: {
        findFirst: async () => null,
      },
      leads: {
        findFirst: async () => null,
      },
    },
  };

  return {
    db: db as never,
    conversation,
    summaries,
    tasks: taskRows,
    runs,
    suggestions,
    getQualification(): StoredQualificationPayload | null {
      for (let i = summaries.length - 1; i >= 0; i--) {
        const d = summaries[i]!.extractedData as StoredQualificationPayload;
        if (d?.kind === QUALIFICATION_EXTRACT_KIND) return d;
      }
      return null;
    },
  };
}

describe("qualification short answers + merge", () => {
  it("2) edades como respuesta corta resuelven el grupo", () => {
    const advance = advanceQuoteQualification({
      intent: "QUOTE",
      inboundText: "35 y 33",
      awaitingField: "ages",
      existing: {},
      existingConfidence: {},
    });
    expect(advance?.merged.ages).toEqual([35, 33]);
    expect(advance?.merged.groupSize).toBe(2);
    expect(advance?.awaitingField).toBe("incomeType");
  });

  it("3) tipo de ingreso en palabras", () => {
    const advance = advanceQuoteQualification({
      intent: "QUOTE",
      inboundText: "Trabajo en relación de dependencia",
      awaitingField: "incomeType",
      existing: { ages: [35, 33], confidence: 0.88 },
      existingConfidence: { ages: 0.88 },
    });
    expect(advance?.merged.incomeType).toBe("RELACION_DEPENDENCIA");
    expect(advance?.awaitingField).toBe("zone");
  });

  it("4) zona: Caballito no se confunde con CABA", () => {
    const hints = extractQualificationHints("vivo en Caballito");
    expect(hints.zone).toBe("Caballito");
    expect(extractQualificationHints("soy de capital federal").zone).toBe("CABA");
  });

  it("5) no repregunta campos conocidos", () => {
    const advance = advanceQuoteQualification({
      intent: "QUOTE",
      inboundText:
        "Hola, quiero cotizar una prepaga para mí y mi esposa, tenemos 42 y 40, soy monotributista y vivo en Caballito",
      awaitingField: null,
      existing: {},
      existingConfidence: {},
    });
    expect(advance?.merged.ages).toEqual([42, 40]);
    expect(advance?.merged.incomeType).toBe("MONOTRIBUTO");
    expect(advance?.merged.zone).toBe("Caballito");
    expect(advance?.awaitingField).toBe("providerInterest");
    expect(advance?.replyText).toMatch(/prepaga de preferencia/i);
  });

  it("6) respuesta con dos campos resuelve ambos", () => {
    const advance = advanceQuoteQualification({
      intent: "QUOTE",
      inboundText: "Soy monotributista y vivo en Palermo",
      awaitingField: "incomeType",
      existing: { ages: [30], confidence: 0.88 },
      existingConfidence: { ages: 0.88 },
    });
    expect(advance?.merged.incomeType).toBe("MONOTRIBUTO");
    expect(advance?.merged.zone).toBe("Palermo");
    expect(advance?.awaitingField).toBe("providerInterest");
  });

  it("8) corrección explícita actualiza dato", () => {
    const hints = extractQualificationHints("Perdón, en realidad tengo 43", "ages");
    expect(hints.ages).toEqual([43]);
    expect(hints.confidence).toBeGreaterThanOrEqual(0.95);
    const { merged } = mergeExtractionByConfidence(
      { ages: [42], confidence: 0.8 },
      { ages: 0.88 },
      hints
    );
    expect(merged.ages).toEqual([43]);
  });

  it("9) mensaje ambiguo no pisa dato confiable", () => {
    const hints = extractQualificationHints("tal vez más adelante");
    expect(hints.ages).toBeUndefined();
    const { merged, changedFields } = mergeExtractionByConfidence(
      { zone: "Palermo", confidence: 0.9 },
      { zone: 0.9 },
      { ...hints, zone: "Belgrano", confidence: 0.4 }
    );
    expect(merged.zone).toBe("Palermo");
    expect(changedFields).not.toContain("zone");
  });

  it("10) calificación completa produce soft handoff", () => {
    const advance = advanceQuoteQualification({
      intent: "QUOTE",
      inboundText: "OSDE",
      awaitingField: "providerInterest",
      existing: { ages: [35, 33], incomeType: "RELACION_DEPENDENCIA", zone: "Palermo", confidence: 0.9 },
      existingConfidence: { zone: 0.9 },
    });
    expect(advance?.needsHuman).toBe(true);
    expect(advance?.reason).toBe("QUOTE_QUALIFIED");
    expect(advance?.awaitingField).toBeNull();
    expect(advance?.replyText).toMatch(/asesor de Opciones de Salud/i);
    expect(advance?.replyText).not.toMatch(/\$\s?\d|en \d+ minutos/i);
  });

  it("copy multiturno: intro solo al inicio; handoff reason QUOTE_QUALIFIED", async () => {
    const t1 = await runAssistantSimulation(null, {
      organizationId: "org-a",
      messageType: "text",
      text: "Hola, quiero cotizar una prepaga",
      persistRun: false,
      knowledgeDocs: [],
    });
    expect(t1.scope.intent).toBe("QUOTE");
    expect(t1.session.awaitingField).toBe("ages");
    expect(t1.reply.text ?? "").toMatch(/te ayudamos a cotizar/i);
    expect(t1.reply.text ?? "").toMatch(/edades/i);

    const t2 = await runAssistantSimulation(null, {
      organizationId: "org-a",
      messageType: "text",
      text: "yo 38, mi pareja 36 y un hijo de 4",
      persistRun: false,
      knowledgeDocs: [],
      session: t1.session,
    });
    expect(t2.session.awaitingField).toBe("incomeType");
    expect(t2.session.extracted.ages).toEqual([38, 36, 4]);
    expect(t2.reply.text ?? "").not.toMatch(/claro|te ayudamos a cotizar|para empezar/i);

    const t3 = await runAssistantSimulation(null, {
      organizationId: "org-a",
      messageType: "text",
      text: "monotributo",
      persistRun: false,
      knowledgeDocs: [],
      session: t2.session,
    });
    expect(t3.session.awaitingField).toBe("zone");
    expect(t3.session.extracted.incomeType).toBe("MONOTRIBUTO");

    const t4 = await runAssistantSimulation(null, {
      organizationId: "org-a",
      messageType: "text",
      text: "Quilmes",
      persistRun: false,
      knowledgeDocs: [],
      session: t3.session,
    });
    expect(t4.session.awaitingField).toBe("providerInterest");

    const t5 = await runAssistantSimulation(null, {
      organizationId: "org-a",
      messageType: "text",
      text: "No tengo preferencia, recomendame vos",
      persistRun: false,
      knowledgeDocs: [],
      session: t4.session,
    });
    expect(t5.handoff.requiresHuman).toBe(true);
    expect(t5.policy.action).toBe("HANDOFF");
    expect(t5.policy.reason).toBe("QUOTE_QUALIFIED");
    expect(t5.handoff.reason).toBe("QUOTE_QUALIFIED");
    expect(t5.reply.text ?? "").toMatch(/asesor de Opciones de Salud/i);
  });

  it("price safety: no inventa precio aunque lo pidan", () => {
    const exact = advanceQuoteQualification({
      intent: "QUOTE_EXACT_PRICE",
      inboundText: "Decime exactamente cuánto sale",
      awaitingField: null,
      existing: {},
      existingConfidence: {},
    });
    expect(exact?.needsHuman).toBe(false);
    expect(exact?.replyText).toMatch(/depende de las edades/i);
    expect(exact?.replyText).not.toMatch(/\$\s*\d/);

    const priced = advanceQuoteQualification({
      intent: "QUOTE_EXACT_PRICE",
      inboundText: "¿El plan sale $90.000?",
      awaitingField: null,
      existing: {},
      existingConfidence: {},
    });
    expect(priced?.replyText).not.toMatch(/90\.?000/);
    expect(priced?.replyText).not.toMatch(/no sale|incorrecto|más caro|más barato/i);
  });
});

describe("productive persistence via processQuoteQualificationTurn", () => {
  it("1) primer mensaje extrae campos y persiste awaitingField", async () => {
    const mem = createMemoryCrm();
    const result = await processQuoteQualificationTurn(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      leadId: "lead-1",
      inboundText: "Quiero cotizar para mi familia: yo 38, mi pareja 36 y un hijo de 4",
      awaitingField: null,
    });
    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.awaitingField).toBe("incomeType");
    expect(mem.conversation.awaitingField).toBe("incomeType");
    expect(mem.getQualification()?.fields.ages).toEqual([38, 36, 4]);
  });

  it("7) nueva llamada conserva el estado desde DB", async () => {
    const mem = createMemoryCrm();
    await processQuoteQualificationTurn(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      leadId: "lead-1",
      inboundText: "Quiero cotizar una prepaga para mí, tengo 30 años",
      awaitingField: null,
    });
    expect(mem.conversation.awaitingField).toBe("incomeType");

    const second = await processQuoteQualificationTurn(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      leadId: "lead-1",
      inboundText: "autónomo",
      awaitingField: mem.conversation.awaitingField,
    });
    expect(second.handled).toBe(true);
    if (!second.handled) return;
    expect(second.fields.incomeType).toBe("AUTONOMO");
    expect(mem.conversation.awaitingField).toBe("zone");
    expect(mem.getQualification()?.fields.ages).toEqual([30]);
  });

  it("11) no duplica tarea QUOTE y persiste needs_human_reason=QUOTE_QUALIFIED", async () => {
    const mem = createMemoryCrm();
    const fields = { ages: [35, 33], groupSize: 2, incomeType: "RELACION_DEPENDENCIA", zone: "Palermo" };
    mem.summaries.push({
      id: "sum-seed",
      conversationId: "conv-1",
      summary: "in progress",
      extractedData: {
        kind: QUALIFICATION_EXTRACT_KIND,
        fields,
        fieldConfidence: { ages: 0.9 } as CrmFieldConfidenceMap,
        status: "in_progress",
      },
      confidence: "0.9",
      createdAt: new Date(),
    });
    mem.conversation.awaitingField = "providerInterest";

    const first = await processQuoteQualificationTurn(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      leadId: "lead-1",
      inboundText: "Swiss Medical",
      awaitingField: "providerInterest",
    });
    expect(first.handled && first.needsHuman).toBe(true);
    expect(mem.tasks.length).toBe(1);
    expect(mem.tasks[0]!.type).toBe("QUOTE");
    expect(mem.conversation.needsHumanReason).toBe("QUOTE_QUALIFIED");
    expect(mem.conversation.needsHuman).toBe(true);

    mem.conversation.autoReplyBlocked = false;
    mem.conversation.needsHuman = false;
    mem.conversation.awaitingField = null;
    const q = mem.getQualification();
    if (q) {
      q.fields = { ...fields, providerInterest: "Swiss Medical" } as CommercialExtraction;
      q.status = "complete";
    }

    const second = await processQuoteQualificationTurn(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      leadId: "lead-1",
      inboundText: "¿Y cuánto me sale entonces?",
      awaitingField: null,
    });
    expect(second.handled).toBe(true);
    if (second.handled) {
      expect(second.needsHuman).toBe(true);
      expect(second.taskCreated).toBe(false);
    }
    expect(mem.tasks.length).toBe(1);
  });
});

describe("parity simulator vs productive decision", () => {
  it("14) misma secuencia → decisiones de negocio equivalentes", async () => {
    const texts = ["Quiero cotizar una prepaga", "40 y 38", "monotributista"];

    let session = emptySimulationSession();
    const simSnapshots: Array<{ awaitingField: string | null; needsHuman: boolean; ages?: unknown; incomeType?: unknown }> = [];
    for (const text of texts) {
      const result = await runAssistantSimulation(null, {
        organizationId: "org-a",
        messageType: "text",
        text,
        persistRun: false,
        knowledgeDocs: [],
        session,
      });
      session = result.session;
      simSnapshots.push({
        awaitingField: result.session.awaitingField,
        needsHuman: result.handoff.requiresHuman,
        ages: result.session.extracted.ages,
        incomeType: result.session.extracted.incomeType,
      });
    }

    const mem = createMemoryCrm();
    const prodSnapshots: typeof simSnapshots = [];
    let awaiting: string | null = null;
    for (const text of texts) {
      const turn = await processQuoteQualificationTurn(mem.db, {
        organizationId: "org-1",
        conversationId: "conv-1",
        leadId: "lead-1",
        inboundText: text,
        awaitingField: awaiting,
      });
      expect(turn.handled).toBe(true);
      if (!turn.handled) return;
      awaiting = mem.conversation.awaitingField;
      prodSnapshots.push({
        awaitingField: turn.awaitingField,
        needsHuman: turn.needsHuman,
        ages: turn.fields.ages,
        incomeType: turn.fields.incomeType,
      });
    }

    expect(prodSnapshots).toEqual(simSnapshots);
    expect(simSnapshots.map((s) => s.awaitingField)).toEqual(["ages", "incomeType", "zone"]);
  });
});

describe("processInboundForAI quote + WhatsApp safety", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("13) SENSITIVE_NEGOTIATION → human handoff sin calificación", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "SUGGESTIONS",
    });
    const mem = createMemoryCrm();
    const result = await processInboundForAI(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: "lead-1",
      inboundText: "Me ofrecieron un 20% de descuento en otra, ¿me igualan?",
      messageType: "text",
    });
    expect(result.replied).toBe(false);
    expect(mem.conversation.needsHuman).toBe(true);
    expect(mem.conversation.needsHumanReason).toBe("SENSITIVE_NEGOTIATION");
    expect(mem.conversation.awaitingField).toBeNull();
  });

  it("13b) salud → handoff; la preexistencia no se guarda como dato de calificación", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "SUGGESTIONS",
    });
    const mem = createMemoryCrm();
    await processInboundForAI(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: "lead-1",
      inboundText: "Tengo diabetes tipo 1, ¿me cubren la preexistencia?",
      messageType: "text",
    });
    expect(mem.conversation.needsHuman).toBe(true);
    expect(mem.conversation.needsHumanReason).toBe("SENSITIVE_HEALTH");
    expect(JSON.stringify(mem.summaries)).not.toMatch(/diabetes/i);
  });

  it("15) AI_MODE OFF no autoenvía nada", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "OFF",
    });
    const mem = createMemoryCrm();
    const result = await processInboundForAI(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: null,
      inboundText: "Quiero cotizar una prepaga para mí, tengo 30 años",
      messageType: "text",
    });
    expect(result.replied).toBe(false);
    expect(shouldAutoSendWhatsApp("OFF", false)).toBe(false);
    expect(mem.suggestions).toHaveLength(0);
    expect(mem.conversation.awaitingField).toBe("incomeType");
  });

  it("16) ningún test toca WhatsApp real (mock lanza si se llama)", async () => {
    vi.spyOn(settingsStore, "getAssistantOrgSettings").mockResolvedValue({
      ...DEFAULT_ASSISTANT_ORG_SETTINGS,
      aiMode: "SUGGESTIONS",
    });
    const mem = createMemoryCrm();
    const result = await processInboundForAI(mem.db, {
      organizationId: "org-1",
      conversationId: "conv-1",
      contactId: "contact-1",
      leadId: null,
      inboundText: "Quiero cotizar una prepaga para mí, tengo 30 años",
      messageType: "text",
    });
    expect(result.replied).toBe(false);
    expect(mem.conversation.awaitingField).toBe("incomeType");
  });
});
