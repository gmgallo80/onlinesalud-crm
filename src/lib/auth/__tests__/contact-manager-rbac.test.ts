import { describe, expect, it } from "vitest";

import { navItemsFor } from "@/components/admin/nav-items";
import { can, type PermissionAction as Action } from "@/lib/auth/permissions";
import {
  canAccessAiPending,
  canAssignLead,
  canAssignTaskToOthers,
  canManageAssistant,
  canManageIntegrations,
  canManageLeads,
  canManageSettings,
  canManageUsers,
  canReplyConversation,
  canReturnConversationToAI,
  canViewAllConversations,
  canViewAllLeads,
  canViewAnalytics,
  canViewAssistantCosts,
  canViewCampaigns,
  canViewContact,
  canViewConversation,
  canViewLead,
  canViewManagerDashboard,
  canViewTask,
  isAgent,
} from "@/lib/auth/policies";
import { USER_ROLES, isUserRole, type UserRole } from "@/lib/auth/types";
import { USER_ROLE_LABELS } from "@/types";

const ALL_ACTIONS: Action[] = [
  "view_dashboard",
  "view_manager_dashboard",
  "manage_leads",
  "manage_all_leads",
  "assign_leads",
  "assign_tasks",
  "manage_campaigns",
  "view_analytics",
  "manage_settings",
  "manage_users",
  "manage_assistant",
  "view_assistant_costs",
  "manage_integrations",
  "view_ai_pending",
  "view_inbox",
  "view_all_conversations",
  "reply_inbox",
];

const EXPECTED: Record<UserRole, Action[]> = {
  ADMIN: ALL_ACTIONS,
  MANAGER: ALL_ACTIONS.filter((a) => a !== "manage_users"),
  CONTACT_MANAGER: [
    "view_dashboard",
    "view_manager_dashboard",
    "manage_leads",
    "manage_all_leads",
    "assign_leads",
    "assign_tasks",
    "view_inbox",
    "view_all_conversations",
    "reply_inbox",
  ],
  AGENT: [
    "view_dashboard",
    "manage_leads",
    "view_ai_pending",
    "view_inbox",
    "reply_inbox",
  ],
};

describe("role catalogue", () => {
  it("has exactly the four roles, CONTACT_MANAGER included", () => {
    expect([...USER_ROLES]).toEqual([
      "ADMIN",
      "MANAGER",
      "CONTACT_MANAGER",
      "AGENT",
    ]);
  });

  it("labels CONTACT_MANAGER as 'Manager de Contactos'", () => {
    expect(USER_ROLE_LABELS.CONTACT_MANAGER).toBe("Manager de Contactos");
    for (const role of USER_ROLES) expect(USER_ROLE_LABELS[role]).toBeTruthy();
  });

  it("isUserRole accepts only known roles", () => {
    for (const role of USER_ROLES) expect(isUserRole(role)).toBe(true);
    for (const bad of ["MANAGER_CONTACT", "manager", "", null, undefined, 1]) {
      expect(isUserRole(bad)).toBe(false);
    }
  });

  it("can() fails closed for unknown roles", () => {
    expect(can("ROOT" as UserRole, "view_dashboard")).toBe(false);
  });
});

describe("permission matrix", () => {
  for (const role of USER_ROLES) {
    it(`${role} has exactly its documented capabilities`, () => {
      const granted = ALL_ACTIONS.filter((a) => can(role, a));
      expect(granted).toEqual(EXPECTED[role]);
    });
  }
});

describe("CONTACT_MANAGER policies", () => {
  const cm = { role: "CONTACT_MANAGER" as const, id: "cm-1" };

  it("is a commercial coordinator: leads, assignment, tasks, dashboard", () => {
    expect(canManageLeads(cm.role)).toBe(true);
    expect(canViewAllLeads(cm.role)).toBe(true);
    expect(canAssignLead(cm.role)).toBe(true);
    expect(canAssignTaskToOthers(cm.role)).toBe(true);
    expect(canViewManagerDashboard(cm.role)).toBe(true);
    expect(isAgent(cm.role)).toBe(false);
  });

  it("sees leads of any agent and unassigned ones", () => {
    expect(canViewLead(cm, { assignedToId: "agent-a" }, "cm-1")).toBe(true);
    expect(canViewLead(cm, { assignedToId: "agent-b" }, "cm-1")).toBe(true);
    expect(canViewLead(cm, { assignedToId: null }, "cm-1")).toBe(true);
    expect(canViewContact(cm, [{ assignedToId: "agent-b" }], "cm-1")).toBe(true);
    expect(canViewContact(cm, [], "cm-1")).toBe(true);
  });

  it("sees all tasks", () => {
    expect(canViewTask(cm, { assignedToId: "agent-a" }, "cm-1")).toBe(true);
    expect(canViewTask(cm, { assignedToId: null }, "cm-1")).toBe(true);
  });

  it("reads and replies to every conversation regardless of lead owner", () => {
    expect(canViewAllConversations(cm.role)).toBe(true);
    for (const owner of ["agent-a", "agent-b", null]) {
      expect(canViewConversation(cm, { leadAssignedToId: owner }, "cm-1")).toBe(true);
      expect(canReplyConversation(cm, { leadAssignedToId: owner }, "cm-1")).toBe(true);
    }
  });

  it("returns conversations to AI only on its own leads (assistant op)", () => {
    expect(canReturnConversationToAI(cm, { leadAssignedToId: "cm-1" }, "cm-1")).toBe(true);
    expect(canReturnConversationToAI(cm, { leadAssignedToId: "agent-a" }, "cm-1")).toBe(false);
    expect(canReturnConversationToAI(cm, { leadAssignedToId: null }, "cm-1")).toBe(false);
  });

  it("is denied campaigns, analytics, team, settings, AI and integrations", () => {
    expect(canViewCampaigns(cm.role)).toBe(false);
    expect(canViewAnalytics(cm.role)).toBe(false);
    expect(canManageUsers(cm.role)).toBe(false);
    expect(canManageSettings(cm.role)).toBe(false);
    expect(canManageAssistant(cm.role)).toBe(false);
    expect(canViewAssistantCosts(cm.role)).toBe(false);
    expect(canAccessAiPending(cm.role)).toBe(false);
    expect(canManageIntegrations(cm.role)).toBe(false);
  });
});

describe("existing roles keep their access", () => {
  it("ADMIN and MANAGER keep campaigns, settings, AI and integrations", () => {
    for (const role of ["ADMIN", "MANAGER"] as const) {
      expect(canViewCampaigns(role)).toBe(true);
      expect(canManageSettings(role)).toBe(true);
      expect(canManageAssistant(role)).toBe(true);
      expect(canAccessAiPending(role)).toBe(true);
      expect(canManageIntegrations(role)).toBe(true);
      expect(canViewAllConversations(role)).toBe(true);
      expect(canReturnConversationToAI({ role }, { leadAssignedToId: "x" }, "me")).toBe(true);
    }
    expect(canManageUsers("ADMIN")).toBe(true);
    expect(canManageUsers("MANAGER")).toBe(false);
  });

  it("AGENT stays limited to its own leads and conversations", () => {
    const agent = { role: "AGENT" as const, id: "agent-a" };
    expect(canViewAllLeads("AGENT")).toBe(false);
    expect(canAssignLead("AGENT")).toBe(false);
    expect(canAssignTaskToOthers("AGENT")).toBe(false);
    expect(canViewAllConversations("AGENT")).toBe(false);
    expect(canViewConversation(agent, { leadAssignedToId: "agent-b" }, "agent-a")).toBe(false);
    expect(canViewConversation(agent, { leadAssignedToId: null }, "agent-a")).toBe(false);
    expect(canReplyConversation(agent, { leadAssignedToId: "agent-b" }, "agent-a")).toBe(false);
    expect(canReplyConversation(agent, { leadAssignedToId: "agent-a" }, "agent-a")).toBe(true);
    expect(canReturnConversationToAI(agent, { leadAssignedToId: "agent-a" }, "agent-a")).toBe(true);
    expect(canReplyConversation(agent, { leadAssignedToId: "agent-a" }, null)).toBe(false);
    // Pendientes IA access predates this role (list filtered to own conversations).
    expect(canAccessAiPending("AGENT")).toBe(true);
  });
});

describe("navigation per role", () => {
  const hrefs = (role: UserRole) => navItemsFor(role).map((i) => i.href);

  it("CONTACT_MANAGER sees commercial modules only", () => {
    const nav = hrefs("CONTACT_MANAGER");
    expect(nav).toEqual(
      expect.arrayContaining([
        "/admin",
        "/admin/leads",
        "/admin/inbox",
        "/admin/pipeline",
        "/admin/tasks",
      ])
    );
    for (const hidden of [
      "/admin/campaigns",
      "/admin/users",
      "/admin/settings",
      "/admin/settings/assistant",
      "/admin/assistant/pending",
    ]) {
      expect(nav).not.toContain(hidden);
    }
  });

  it("ADMIN sees team; MANAGER sees campaigns/settings but not team", () => {
    expect(hrefs("ADMIN")).toEqual(
      expect.arrayContaining(["/admin/campaigns", "/admin/users", "/admin/settings"])
    );
    expect(hrefs("MANAGER")).toEqual(
      expect.arrayContaining(["/admin/campaigns", "/admin/settings"])
    );
    expect(hrefs("MANAGER")).not.toContain("/admin/users");
  });

  it("AGENT never sees campaigns, team or settings", () => {
    const nav = hrefs("AGENT");
    for (const hidden of ["/admin/campaigns", "/admin/users", "/admin/settings"]) {
      expect(nav).not.toContain(hidden);
    }
  });
});
