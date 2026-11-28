import { describe, expect, it } from "vitest";
import { computeLeadScore, scoreToBand } from "../scoring";

describe("computeLeadScore", () => {
  it("returns zero for an empty lead", () => {
    const result = computeLeadScore({});
    expect(result.score).toBe(0);
    expect(result.band).toBe("LOW");
  });

  it("weights timeline", () => {
    expect(computeLeadScore({ timeline: "ASAP" }).breakdown.timeline).toBe(25);
    expect(computeLeadScore({ timeline: "1_3_MONTHS" }).breakdown.timeline).toBe(15);
    expect(computeLeadScore({ timeline: "EVALUATING" }).breakdown.timeline).toBe(4);
  });

  it("gives more points to derivación de aportes than to particular", () => {
    const dep = computeLeadScore({ incomeType: "RELACION_DEPENDENCIA" }).score;
    const part = computeLeadScore({ incomeType: "PARTICULAR" }).score;
    expect(dep).toBeGreaterThan(part);
  });

  it("reaches HOT for a complete, urgent lead and clamps at 100", () => {
    const result = computeLeadScore({
      timeline: "ASAP",
      familyMembersWithAge: 3,
      incomeType: "RELACION_DEPENDENCIA",
      zone: "Caballito",
      hasInterestedProvider: true,
      hasEmail: true,
      whatsappResponded: true,
      docsAvailable: true,
    });
    expect(result.score).toBe(100);
    expect(result.band).toBe("HOT");
  });
});

describe("scoreToBand", () => {
  it("maps thresholds", () => {
    expect(scoreToBand(29)).toBe("LOW");
    expect(scoreToBand(30)).toBe("MEDIUM");
    expect(scoreToBand(60)).toBe("HIGH");
    expect(scoreToBand(80)).toBe("HOT");
  });
});
