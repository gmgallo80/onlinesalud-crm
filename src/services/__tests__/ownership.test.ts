import { describe, expect, it } from "vitest";

import {
  canAssignLead,
  canViewCampaigns,
  canViewLead,
} from "@/lib/auth/policies";
import { distinctAssigneeLabels, leadOwnershipCondition } from "@/services/ownership";

/**
 * Assignment + campaign gate smoke tests (pure policy layer).
 * History persistence is covered by activity metadata contract in ownership service.
 */
describe("assignment policy matrix", () => {
  it("MANAGER can assign and reassign", () => {
    expect(canAssignLead("MANAGER")).toBe(true);
  });

  it("ADMIN can assign", () => {
    expect(canAssignLead("ADMIN")).toBe(true);
  });

  it("AGENT cannot assign or reassign", () => {
    expect(canAssignLead("AGENT")).toBe(false);
  });
});

describe("campaign API gate", () => {
  it("AGENT denied campaigns and sync conceptually via canViewCampaigns", () => {
    expect(canViewCampaigns("AGENT")).toBe(false);
  });

  it("MANAGER allowed", () => {
    expect(canViewCampaigns("MANAGER")).toBe(true);
  });
});

describe("reassignment access flip", () => {
  it("after reassignment from A to B, A loses access and B gains it", () => {
    const agentA = { role: "AGENT" as const, id: "a" };
    const agentB = { role: "AGENT" as const, id: "b" };

    // Assigned to A
    expect(canViewLead(agentA, { assignedToId: "a" }, "a")).toBe(true);
    expect(canViewLead(agentB, { assignedToId: "a" }, "b")).toBe(false);

    // Reassigned to B
    expect(canViewLead(agentA, { assignedToId: "b" }, "a")).toBe(false);
    expect(canViewLead(agentB, { assignedToId: "b" }, "b")).toBe(true);
  });
});

describe("assignee option labels", () => {
  it("adds the email only when two active users share a name", () => {
    expect(
      distinctAssigneeLabels([
        { id: "1", fullName: "Agente Demo", email: "agente@onlinesalud.demo" },
        { id: "2", fullName: "agente demo ", email: "otro@onlinesalud.com.ar" },
        { id: "3", fullName: "Admin Demo", email: "admin@onlinesalud.demo" },
      ])
    ).toEqual([
      { id: "1", fullName: "Agente Demo (agente@onlinesalud.demo)" },
      { id: "2", fullName: "agente demo  (otro@onlinesalud.com.ar)" },
      { id: "3", fullName: "Admin Demo" },
    ]);
  });
});

describe("lead ownership SQL condition", () => {
  it("managers get no ownership filter; agents filter by their users.id; null fails closed", () => {
    expect(leadOwnershipCondition("ADMIN", "a")).toBeUndefined();
    expect(leadOwnershipCondition("MANAGER", null)).toBeUndefined();
    expect(leadOwnershipCondition("AGENT", "a")).toBeDefined();
    expect(leadOwnershipCondition("AGENT", null)).toBeDefined();
  });
});
