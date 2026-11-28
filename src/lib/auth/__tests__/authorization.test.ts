import { describe, expect, it } from "vitest";

import { can } from "@/lib/auth/permissions";
import {
  canAssignLead,
  canManageSettings,
  canManageUsers,
  canViewAllLeads,
  canViewAnalytics,
  canViewCampaigns,
  canViewConversation,
  canViewLead,
  canViewManagerDashboard,
  canViewTask,
} from "@/lib/auth/policies";
import type { SessionUser } from "@/lib/auth/types";

function user(
  role: SessionUser["role"],
  id = "user-1"
): Pick<SessionUser, "role" | "id"> {
  return { role, id };
}

describe("role permissions", () => {
  it("ADMIN has full access including users", () => {
    expect(can("ADMIN", "manage_users")).toBe(true);
    expect(can("ADMIN", "manage_campaigns")).toBe(true);
    expect(can("ADMIN", "assign_leads")).toBe(true);
    expect(canViewAnalytics("ADMIN")).toBe(true);
    expect(canManageUsers("ADMIN")).toBe(true);
  });

  it("MANAGER has commercial access but not manage_users", () => {
    expect(canViewAllLeads("MANAGER")).toBe(true);
    expect(canAssignLead("MANAGER")).toBe(true);
    expect(canViewCampaigns("MANAGER")).toBe(true);
    expect(canViewAnalytics("MANAGER")).toBe(true);
    expect(canViewManagerDashboard("MANAGER")).toBe(true);
    expect(canManageSettings("MANAGER")).toBe(true);
    expect(canManageUsers("MANAGER")).toBe(false);
  });

  it("AGENT cannot access campaigns, analytics, settings, all leads", () => {
    expect(canViewAllLeads("AGENT")).toBe(false);
    expect(canAssignLead("AGENT")).toBe(false);
    expect(canViewCampaigns("AGENT")).toBe(false);
    expect(canViewAnalytics("AGENT")).toBe(false);
    expect(canViewManagerDashboard("AGENT")).toBe(false);
    expect(canManageSettings("AGENT")).toBe(false);
    expect(can("AGENT", "manage_leads")).toBe(true);
  });
});

describe("lead ownership", () => {
  const agent = user("AGENT", "agent-a");
  const manager = user("MANAGER", "mgr-1");
  const admin = user("ADMIN", "adm-1");

  it("AGENT can read own lead", () => {
    expect(
      canViewLead(agent, { assignedToId: "agent-a" }, "agent-a")
    ).toBe(true);
  });

  it("AGENT cannot read another agent lead", () => {
    expect(
      canViewLead(agent, { assignedToId: "agent-b" }, "agent-a")
    ).toBe(false);
  });

  it("AGENT cannot read unassigned lead", () => {
    expect(canViewLead(agent, { assignedToId: null }, "agent-a")).toBe(false);
  });

  it("MANAGER can read all leads including unassigned", () => {
    expect(canViewLead(manager, { assignedToId: null }, "mgr-1")).toBe(true);
    expect(canViewLead(manager, { assignedToId: "agent-b" }, "mgr-1")).toBe(
      true
    );
  });

  it("ADMIN can read all leads", () => {
    expect(canViewLead(admin, { assignedToId: "agent-b" }, "adm-1")).toBe(true);
    expect(canViewLead(admin, { assignedToId: null }, "adm-1")).toBe(true);
  });
});

describe("assignment permissions", () => {
  it("MANAGER and ADMIN can assign; AGENT cannot", () => {
    expect(canAssignLead("MANAGER")).toBe(true);
    expect(canAssignLead("ADMIN")).toBe(true);
    expect(canAssignLead("AGENT")).toBe(false);
  });
});

describe("conversation ownership", () => {
  const agent = user("AGENT");

  it("AGENT can read own conversation", () => {
    expect(
      canViewConversation(agent, { leadAssignedToId: "user-1" }, "user-1")
    ).toBe(true);
  });

  it("AGENT cannot read foreign conversation", () => {
    expect(
      canViewConversation(agent, { leadAssignedToId: "other" }, "user-1")
    ).toBe(false);
  });

  it("AGENT cannot access unassigned lead conversation", () => {
    expect(
      canViewConversation(agent, { leadAssignedToId: null }, "user-1")
    ).toBe(false);
  });

  it("MANAGER can read all conversations", () => {
    expect(
      canViewConversation(user("MANAGER"), { leadAssignedToId: "other" }, "m")
    ).toBe(true);
  });
});

describe("task ownership", () => {
  const agent = user("AGENT", "agent-a");

  it("AGENT sees own assigned tasks", () => {
    expect(
      canViewTask(agent, { assignedToId: "agent-a" }, "agent-a")
    ).toBe(true);
  });

  it("AGENT does not see tasks on own leads assigned to others", () => {
    expect(
      canViewTask(
        agent,
        { assignedToId: "other", leadAssignedToId: "agent-a" },
        "agent-a"
      )
    ).toBe(false);
  });

  it("AGENT does not see foreign tasks", () => {
    expect(
      canViewTask(
        agent,
        { assignedToId: "other", leadAssignedToId: "other" },
        "agent-a"
      )
    ).toBe(false);
  });

  it("MANAGER sees all tasks", () => {
    expect(
      canViewTask(
        user("MANAGER"),
        { assignedToId: "other", leadAssignedToId: "other" },
        "mgr"
      )
    ).toBe(true);
  });
});

describe("campaigns access", () => {
  it("MANAGER and ADMIN can access campaigns; AGENT denied", () => {
    expect(canViewCampaigns("MANAGER")).toBe(true);
    expect(canViewCampaigns("ADMIN")).toBe(true);
    expect(canViewCampaigns("AGENT")).toBe(false);
  });

  it("AGENT cannot access analytics", () => {
    expect(canViewAnalytics("AGENT")).toBe(false);
    expect(canViewAnalytics("MANAGER")).toBe(true);
  });
});
