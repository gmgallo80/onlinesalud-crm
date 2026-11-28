import { describe, expect, it } from "vitest";
import {
  computeFunnel,
  conversionByProvider,
  conversionBySeller,
  conversionBySource,
  formatDays,
  formatRate,
  lostReasonBreakdown,
  salesInRange,
  timeInStages,
  type LeadFact,
  type StageEvent,
} from "../sales-metrics";

const d = (day: number) => new Date(Date.UTC(2026, 10, day, 12));

function lead(id: string, patch: Partial<LeadFact> = {}): LeadFact {
  return {
    id,
    stage: "NEW",
    createdAt: d(1),
    assignedToId: "ana",
    assigneeName: "Ana",
    quotedProviderId: null,
    quotedProviderName: null,
    source: "whatsapp",
    campaignId: null,
    campaignName: null,
    utmSource: null,
    enrollmentDate: null,
    quotedAmount: null,
    lostReason: null,
    ...patch,
  };
}

const leads: LeadFact[] = [
  lead("a", { stage: "WON", quotedProviderId: "m", quotedProviderName: "Medifé", quotedAmount: 100000, enrollmentDate: "2026-11-20", campaignName: "Meta Nov" }),
  lead("b", { stage: "LOST", lostReason: "PRICE", quotedProviderId: "m", quotedProviderName: "Medifé" }),
  lead("c", { stage: "CONTACTED", assignedToId: "beto", assigneeName: "Beto" }),
  lead("d", { stage: "NEW", assignedToId: null, assigneeName: null, utmSource: "google" }),
];

const events: StageEvent[] = [
  { leadId: "a", toStage: "CONTACTED", createdAt: d(2) },
  { leadId: "a", toStage: "QUOTED", createdAt: d(4) },
  { leadId: "a", toStage: "SUBMITTED", createdAt: d(5) },
  { leadId: "a", toStage: "WON", createdAt: d(11) },
  { leadId: "b", toStage: "CONTACTED", createdAt: d(3) },
  { leadId: "b", toStage: "QUOTED", createdAt: d(5) },
  { leadId: "b", toStage: "LOST", createdAt: d(9) },
  { leadId: "c", toStage: "CONTACTED", createdAt: d(2) },
  { leadId: "zz", toStage: "WON", createdAt: d(2) },
];

describe("computeFunnel", () => {
  it("counts reached steps by history, so lost leads count for steps they passed", () => {
    const f = computeFunnel(leads, events);
    const reached = Object.fromEntries(f.steps.map((s) => [s.stage, s.reached]));
    expect(reached).toEqual({ NEW: 4, CONTACTED: 3, QUOTED: 2, DOCUMENTATION: 1, SUBMITTED: 1, WON: 1 });
    expect(f.lost).toBe(1);
    expect(f.total).toBe(4);
    expect(f.steps[2]!.rateFromPrevious).toBeCloseTo(2 / 3);
    expect(f.steps[0]!.rateFromPrevious).toBeNull();
  });
});

describe("conversion breakdowns", () => {
  it("by seller", () => {
    const rows = conversionBySeller(leads, events);
    const ana = rows.find((r) => r.key === "ana")!;
    expect(ana).toMatchObject({ leads: 2, quoted: 2, won: 1, lost: 1, wonAmount: 100000, conversion: 0.5 });
    expect(rows.find((r) => r.key === "none")?.label).toBe("Sin asignar");
    expect(rows[0]!.key).toBe("ana");
  });
  it("by provider", () => {
    const rows = conversionByProvider(leads, events);
    expect(rows.find((r) => r.key === "m")).toMatchObject({ label: "Medifé", leads: 2, won: 1 });
    expect(rows.find((r) => r.key === "none")?.leads).toBe(2);
  });
  it("by source prefers campaign, then UTM, then source", () => {
    const labels = conversionBySource(leads, events).map((r) => r.label).sort();
    expect(labels).toEqual(["Campaña: Meta Nov", "UTM: google", "WhatsApp"]);
  });
});

describe("salesInRange", () => {
  it("uses the enrollment date", () => {
    expect(salesInRange(leads, "2026-11-01", "2026-11-30")).toMatchObject({ count: 1, monthlyAmount: 100000 });
    expect(salesInRange(leads, "2026-12-01", "2026-12-31").count).toBe(0);
  });
});

describe("timeInStages", () => {
  it("measures completed stays only", () => {
    const t = timeInStages(leads, events);
    const byStage = Object.fromEntries(t.rows.map((r) => [r.stage, r]));
    // NEW: a 1d, b 2d, c 1d
    expect(byStage.NEW).toMatchObject({ samples: 3, avgDays: 1.3, medianDays: 1 });
    // QUOTED: a 1d, b 4d
    expect(byStage.QUOTED).toMatchObject({ samples: 2, avgDays: 2.5 });
    expect(byStage.SUBMITTED).toMatchObject({ samples: 1, avgDays: 6 });
    expect(byStage.DOCUMENTATION.samples).toBe(0);
    expect(t.daysToWon).toMatchObject({ samples: 1, avgDays: 10 });
  });
});

describe("helpers", () => {
  it("lost reasons and formatting", () => {
    expect(lostReasonBreakdown(leads)).toEqual([{ reason: "PRICE", count: 1 }]);
    expect(formatRate(0.5)).toBe("50%");
    expect(formatRate(null)).toBe("—");
    expect(formatDays(0.5)).toBe("12 h");
    expect(formatDays(2.5)).toBe("2.5 d");
  });
});
