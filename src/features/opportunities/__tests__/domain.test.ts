import { describe, expect, it } from "vitest";

import {
  isOpenOpportunity,
  isTerminalLeadStage,
  selectInboundLead,
  type InboundLeadCandidate,
} from "@/features/opportunities/domain";
import type { LeadStage } from "@/types";

const at = (day: number) => new Date(`2026-01-${String(day).padStart(2, "0")}T12:00:00Z`);

function lead(
  id: string,
  stage: LeadStage,
  day: number,
  commercialClassification: InboundLeadCandidate["commercialClassification"] = "LEAD"
): InboundLeadCandidate {
  return { id, stage, commercialClassification, createdAt: at(day) };
}

describe("terminal stages", () => {
  it("WON and LOST close an opportunity; the rest stay open", () => {
    expect(isTerminalLeadStage("WON")).toBe(true);
    expect(isTerminalLeadStage("LOST")).toBe(true);
    for (const stage of [
      "NEW",
      "CONTACTED",
      "QUOTED",
      "DOCUMENTATION",
      "SUBMITTED",
    ] satisfies LeadStage[]) {
      expect(isTerminalLeadStage(stage)).toBe(false);
    }
  });

  it("NO_LEAD is never open, whatever the stage", () => {
    expect(isOpenOpportunity({ stage: "NEW", commercialClassification: "NO_LEAD" })).toBe(false);
    expect(isOpenOpportunity({ stage: "NEW", commercialClassification: "LEAD" })).toBe(true);
    expect(isOpenOpportunity({ stage: "LOST", commercialClassification: "LEAD" })).toBe(false);
  });
});

describe("selectInboundLead", () => {
  it("no candidates → create new", () => {
    expect(selectInboundLead([])).toBeNull();
  });

  it("reuses an open NEW lead", () => {
    expect(selectInboundLead([lead("a", "NEW", 1)])?.id).toBe("a");
  });

  it.each(["LOST", "WON"] as LeadStage[])("never reuses a %s lead", (stage) => {
    expect(selectInboundLead([lead("a", stage, 1)])).toBeNull();
  });

  it("never reuses a NO_LEAD row", () => {
    expect(selectInboundLead([lead("a", "NEW", 1, "NO_LEAD")])).toBeNull();
  });

  it("picks the open one among terminal / NO_LEAD rows", () => {
    const picked = selectInboundLead([
      lead("lost", "LOST", 9),
      lead("nolead", "NEW", 8, "NO_LEAD"),
      lead("open", "CONTACTED", 2),
      lead("won", "WON", 5),
    ]);
    expect(picked?.id).toBe("open");
  });

  it("prefers the conversation's lead when still open", () => {
    const candidates = [lead("newer", "NEW", 9), lead("older", "QUOTED", 1)];
    expect(selectInboundLead(candidates, "older")?.id).toBe("older");
  });

  it("falls back to the newest open lead when the preferred one is closed", () => {
    const candidates = [
      lead("preferred", "LOST", 10),
      lead("old", "NEW", 1),
      lead("recent", "NEW", 5),
    ];
    expect(selectInboundLead(candidates, "preferred")?.id).toBe("recent");
  });

  it("ignores an unknown preferred id", () => {
    expect(selectInboundLead([lead("a", "NEW", 1)], "ghost")?.id).toBe("a");
  });
});
