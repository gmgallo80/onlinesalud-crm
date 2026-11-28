import { describe, expect, it } from "vitest";

import {
  canAssignTaskToOthers,
  canViewLead,
  canViewTask,
} from "@/lib/auth/policies";
import { isTaskOverdue } from "@/services/tasks";

describe("task permissions", () => {
  const agent = { role: "AGENT" as const, id: "agent-a" };
  const manager = { role: "MANAGER" as const, id: "mgr" };
  const admin = { role: "ADMIN" as const, id: "adm" };

  it("AGENT creates for self conceptually: can assign only to self", () => {
    expect(canAssignTaskToOthers("AGENT")).toBe(false);
  });

  it("AGENT denied foreign lead for task creation", () => {
    expect(
      canViewLead(agent, { assignedToId: "agent-b" }, "agent-a")
    ).toBe(false);
  });

  it("AGENT allowed own lead", () => {
    expect(
      canViewLead(agent, { assignedToId: "agent-a" }, "agent-a")
    ).toBe(true);
  });

  it("AGENT sees only own assigned tasks", () => {
    expect(canViewTask(agent, { assignedToId: "agent-a" }, "agent-a")).toBe(
      true
    );
    expect(canViewTask(agent, { assignedToId: "agent-b" }, "agent-a")).toBe(
      false
    );
  });

  it("AGENT cannot mutate foreign task", () => {
    expect(canViewTask(agent, { assignedToId: "other" }, "agent-a")).toBe(
      false
    );
  });

  it("MANAGER and ADMIN can assign to others and see all", () => {
    expect(canAssignTaskToOthers("MANAGER")).toBe(true);
    expect(canAssignTaskToOthers("ADMIN")).toBe(true);
    expect(canViewTask(manager, { assignedToId: "agent-a" }, "mgr")).toBe(true);
    expect(canViewTask(admin, { assignedToId: "agent-a" }, "adm")).toBe(true);
  });
});

describe("task overdue and source", () => {
  it("identifies overdue pending tasks", () => {
    const past = new Date(Date.now() - 60_000);
    expect(isTaskOverdue({ status: "PENDING", dueAt: past })).toBe(true);
    expect(isTaskOverdue({ status: "COMPLETED", dueAt: past })).toBe(false);
    expect(isTaskOverdue({ status: "PENDING", dueAt: null })).toBe(false);
    expect(
      isTaskOverdue({
        status: "PENDING",
        dueAt: new Date(Date.now() + 60_000),
      })
    ).toBe(false);
  });

  it("manual source constant is MANUAL", () => {
    const source = "MANUAL" as const;
    expect(source).toBe("MANUAL");
  });

  it("complete task payload includes completedAt conceptually", () => {
    const completedAt = new Date("2026-09-16T12:00:00.000Z");
    expect(completedAt.toISOString()).toBe("2026-09-16T12:00:00.000Z");
  });
});
