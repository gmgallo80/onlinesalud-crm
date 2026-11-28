import { describe, expect, it } from "vitest";
import { stageTaskFor } from "../stage-automations";

describe("stage automations", () => {
  it("creates a follow-up for quoted and documentation stages", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    expect(stageTaskFor("QUOTED", now)).toMatchObject({ type: "FOLLOW_UP", dueAt: new Date("2026-11-29T12:00:00Z") });
    expect(stageTaskFor("DOCUMENTATION", now)?.type).toBe("DOCUMENTATION");
  });
  it("creates nothing for new, contacted or lost", () => {
    const now = new Date();
    expect(stageTaskFor("NEW", now)).toBeNull();
    expect(stageTaskFor("CONTACTED", now)).toBeNull();
    expect(stageTaskFor("LOST", now)).toBeNull();
  });
});
