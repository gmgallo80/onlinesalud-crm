import { describe, expect, it } from "vitest";

import {
  aggregateAssistantCosts,
  applySuggestionDecision,
  buildAssistantCrmContext,
  buildHandoffPlan,
  canSkipLlmForAwaitingField,
  estimateCostUsd,
  findActivePricing,
  isBannedModel,
  isBudgetHardLimitReached,
  LexicalKnowledgeRetriever,
  markJobFailurePlan,
  mergeExtractionByConfidence,
  parseAssistantOrgSettings,
  parseShortAnswer,
  resolveAssistantModel,
  selectModelForDifficulty,
  serializeCrmContext,
  shouldAutoSendWhatsApp,
  shouldCreateSuggestion,
} from "@/features/assistant";

describe("AI_MODE gates", () => {
  it("OFF never auto-sends", () => {
    expect(shouldAutoSendWhatsApp("OFF", false)).toBe(false);
    expect(shouldCreateSuggestion("OFF", true)).toBe(false);
  });
  it("SUGGESTIONS never auto-sends but creates suggestions", () => {
    expect(shouldAutoSendWhatsApp("SUGGESTIONS", false)).toBe(false);
    expect(shouldCreateSuggestion("SUGGESTIONS", true)).toBe(true);
  });
  it("AUTO_AFTER_HOURS sends only outside hours", () => {
    expect(shouldAutoSendWhatsApp("AUTO_AFTER_HOURS", true)).toBe(false);
    expect(shouldAutoSendWhatsApp("AUTO_AFTER_HOURS", false)).toBe(true);
  });
});

describe("org settings parse", () => {
  it("defaults to OFF (fail closed)", () => {
    expect(parseAssistantOrgSettings(null).aiMode).toBe("OFF");
  });

  it("parses AI_MODE and budget", () => {
    const s = parseAssistantOrgSettings({
      aiMode: "SUGGESTIONS",
      budget: { monthlyAiBudgetUsd: 10, hardLimitEnabled: true },
    });
    expect(s.aiMode).toBe("SUGGESTIONS");
    expect(s.budget.monthlyAiBudgetUsd).toBe(10);
    expect(s.models.defaultModel).toBe("gpt-5-nano");
  });
});

describe("knowledge retriever", () => {
  it("only returns ACTIVE docs for org", async () => {
    const r = new LexicalKnowledgeRetriever([
      {
        id: "1",
        organizationId: "org-a",
        title: "Horarios Opciones de Salud",
        body: "Atendemos CABA y GBA",
        status: "ACTIVE",
      },
      {
        id: "2",
        organizationId: "org-a",
        title: "Borrador",
        body: "Atendemos CABA",
        status: "DRAFT",
      },
      {
        id: "3",
        organizationId: "org-b",
        title: "Horarios",
        body: "Atendemos CABA",
        status: "ACTIVE",
      },
    ]);
    const hits = await r.search({
      organizationId: "org-a",
      query: "horarios CABA",
      limit: 5,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.documentId).toBe("1");
  });
});

describe("extraction confidence merge", () => {
  it("does not overwrite higher confidence CRM field", () => {
    const result = mergeExtractionByConfidence(
      { ages: [42, 40], zone: "Palermo" },
      { ages: 0.9, zone: 0.5 },
      {
        ages: [42],
        zone: "Belgrano",
        confidence: 0.6,
        sourceMessageId: "m1",
      }
    );
    expect(result.merged.ages).toEqual([42, 40]);
    expect(result.merged.zone).toBe("Belgrano");
    expect(result.changedFields).toEqual(["zone"]);
  });
});

describe("awaiting field short answers", () => {
  it("parses ages, income and timeframe without LLM", () => {
    expect(parseShortAnswer("ages", "42 y 40").matched).toBe(true);
    expect(parseShortAnswer("incomeType", "soy monotributista").matched).toBe(true);
    expect(parseShortAnswer("zone", "Caballito").matched).toBe(true);
    expect(parseShortAnswer("ages", "no sé").matched).toBe(false);
    expect(canSkipLlmForAwaitingField("ages", "35")).toBe(true);
    expect(canSkipLlmForAwaitingField(null, "35")).toBe(false);
  });
});

describe("CRM context minimization", () => {
  it("omits empty keys", () => {
    const ctx = buildAssistantCrmContext({
      contact: { firstName: "Ana", lastName: null },
      lead: { stage: "NEW" },
      coverage: {},
      summary: "Quiere cotizar para su familia en Palermo",
    });
    const s = serializeCrmContext(ctx);
    expect(s).toContain("Ana");
    expect(s).not.toContain("lastName");
    expect(s).not.toContain("coverage");
    expect(s).toContain("Palermo");
  });
});

describe("handoff plan", () => {
  it("blocks auto-reply and sets priority", () => {
    const plan = buildHandoffPlan({ reason: "Negociación", priority: "URGENT" });
    expect(plan.needsHuman).toBe(true);
    expect(plan.autoReplyBlocked).toBe(true);
    expect(plan.createTask).toBe(true);
    expect(plan.priority).toBe("URGENT");
  });
});

describe("suggestions audit", () => {
  it("Usar / Editar / Descartar", () => {
    expect(
      applySuggestionDecision({
        status: "PENDING",
        decision: "USED",
        suggestedBody: "Hola",
      }).finalBody
    ).toBe("Hola");
    expect(
      applySuggestionDecision({
        status: "PENDING",
        decision: "EDITED",
        suggestedBody: "Hola",
        editedBody: "Hola editado",
      }).status
    ).toBe("EDITED");
    expect(
      applySuggestionDecision({
        status: "PENDING",
        decision: "DISCARDED",
        suggestedBody: "Hola",
      }).finalBody
    ).toBeNull();
  });
});

describe("pricing + budget", () => {
  it("estimates from versioned pricing table rows", () => {
    const pricing = findActivePricing(
      [
        {
          provider: "openai",
          model: "gpt-5-nano",
          inputUsdPer1M: 0.1,
          outputUsdPer1M: 0.4,
          effectiveFrom: new Date("2020-01-01"),
        },
      ],
      "openai",
      "gpt-5-nano"
    );
    expect(estimateCostUsd(pricing, { inputTokens: 1_000_000, outputTokens: 0 })).toBe(
      0.1
    );
  });

  it("aggregates costs and hard limit", () => {
    const now = new Date();
    const bucket = aggregateAssistantCosts(
      [
        {
          model: "gpt-5-nano",
          estimatedCostUsd: 0.02,
          assistantSkipped: false,
          createdAt: now,
        },
        {
          model: "gpt-5-nano",
          estimatedCostUsd: 0,
          assistantSkipped: true,
          createdAt: now,
        },
      ],
      { from: new Date(now.getTime() - 1000), to: new Date(now.getTime() + 1000) }
    );
    expect(bucket.totalCostUsd).toBe(0.02);
    expect(bucket.skipped).toBe(1);
    expect(isBudgetHardLimitReached(50, 50, true)).toBe(true);
    expect(isBudgetHardLimitReached(49, 50, true)).toBe(false);
  });
});

describe("models — single economical, no escalation", () => {
  it("bans flagship gpt-5.4", () => {
    expect(isBannedModel("gpt-5.4")).toBe(true);
  });
  it("uses same model for hard queries", () => {
    const cfg = { defaultModel: "gpt-5-nano" };
    expect(selectModelForDifficulty("generation", "complex", cfg)).toBe(
      resolveAssistantModel("classification", cfg)
    );
  });
});

describe("job backoff", () => {
  it("retries then DEAD", () => {
    expect(markJobFailurePlan({ attempts: 0, maxAttempts: 3 }).status).toBe(
      "PENDING"
    );
    expect(markJobFailurePlan({ attempts: 2, maxAttempts: 3 }).status).toBe(
      "DEAD"
    );
  });
});
