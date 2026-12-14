import { describe, expect, it } from "vitest";

import { isSelfLoop, matchesEvent, parseAction, parseAudience, parseTrigger, requiredTag } from "../types";

const TAG = "11111111-1111-4111-8111-111111111111";
const TAG2 = "22222222-2222-4222-8222-222222222222";

describe("automation config", () => {
  it("parses triggers", () => {
    expect(parseTrigger("STAGE_ENTERED", { stage: "QUOTED" })).toEqual({ type: "STAGE_ENTERED", stage: "QUOTED" });
    expect(parseTrigger("IDLE_IN_STAGE", { stage: "CONTACTED", days: "3" })).toEqual({ type: "IDLE_IN_STAGE", stage: "CONTACTED", days: 3 });
    expect(parseTrigger("LEAD_CREATED", { source: "" })).toEqual({ type: "LEAD_CREATED", source: null });
    expect(() => parseTrigger("TAG_ADDED", { tagId: "x" })).toThrow();
    expect(() => parseTrigger("IDLE_IN_STAGE", { stage: "QUOTED", days: 0 })).toThrow();
    expect(() => parseTrigger("NOPE", {})).toThrow();
    expect(parseTrigger("LEAD_CREATED", { source: "", withTag: TAG })).toEqual({ type: "LEAD_CREATED", source: null, withTag: TAG });
    expect(parseTrigger("IDLE_IN_STAGE", { stage: "QUOTED", days: 2, withTag: "" })).toEqual({ type: "IDLE_IN_STAGE", stage: "QUOTED", days: 2 });
    expect(() => parseTrigger("STAGE_ENTERED", { stage: "QUOTED", withTag: "x" })).toThrow();
    expect(requiredTag(parseTrigger("STAGE_ENTERED", { stage: "QUOTED", withTag: TAG }))).toBe(TAG);
    expect(requiredTag(parseTrigger("TAG_ADDED", { tagId: TAG, withTag: TAG2 }))).toBeNull();
  });

  it("parses actions with defaults", () => {
    expect(parseAction("CREATE_TASK", { title: "Llamar", dueInHours: "2" })).toEqual({ type: "CREATE_TASK", title: "Llamar", dueInHours: 2, taskType: "FOLLOW_UP", priority: "MEDIUM" });
    expect(() => parseAction("CREATE_TASK", { title: "" })).toThrow();
    expect(parseAction("ADD_TAG", { tagId: TAG })).toEqual({ type: "ADD_TAG", tagId: TAG });
    expect(() => parseAction("SEND_EMAIL", { templateId: "" })).toThrow();
  });

  it("matches events and avoids loops", () => {
    expect(matchesEvent({ type: "STAGE_ENTERED", stage: "WON" }, { type: "STAGE_ENTERED", stage: "WON" })).toBe(true);
    expect(matchesEvent({ type: "STAGE_ENTERED", stage: "WON" }, { type: "STAGE_ENTERED", stage: "LOST" })).toBe(false);
    expect(matchesEvent({ type: "LEAD_CREATED", source: null }, { type: "LEAD_CREATED", source: "x" })).toBe(true);
    expect(matchesEvent({ type: "LEAD_CREATED", source: "a" }, { type: "LEAD_CREATED", source: "b" })).toBe(false);
    expect(matchesEvent({ type: "TAG_ADDED", tagId: TAG }, { type: "TAG_ADDED", tagIds: [TAG2, TAG] })).toBe(true);
    expect(isSelfLoop({ type: "TAG_ADDED", tagId: TAG }, { type: "ADD_TAG", tagId: TAG })).toBe(true);
  });

  it("parses audiences", () => {
    expect(parseAudience({ include: [TAG, TAG], exclude: [TAG, TAG2], match: "all" })).toEqual({ include: [TAG], exclude: [TAG2], match: "all", includeArchived: false });
    expect(() => parseAudience({ include: [] })).toThrow();
    expect(parseAudience({ include: [], segments: ["NO_RESPONSE", "ARCHIVED", "NOPE", "ARCHIVED"] })).toEqual({ include: [], exclude: [], match: "any", includeArchived: false, segments: ["NO_RESPONSE", "ARCHIVED"] });
    expect(() => parseAudience({ include: [], segments: ["NOPE"] })).toThrow();
  });
});
