import { can } from "@/lib/auth/permissions";
import type { SessionUser, UserRole } from "@/lib/auth/types";

/**
 * Central authorization policies.
 * Prefer these helpers over scattered `if (role === …)` checks.
 */

/** Commercial work on leads in scope (stage, notes, classification). */
export function canManageLeads(role: UserRole): boolean {
  return can(role, "manage_leads");
}

export function canViewAllLeads(role: UserRole): boolean {
  return can(role, "manage_all_leads");
}

export function canAssignLead(role: UserRole): boolean {
  return can(role, "assign_leads");
}

export function canViewLead(
  user: Pick<SessionUser, "role" | "id">,
  lead: { assignedToId: string | null },
  dbUserId: string | null
): boolean {
  if (canViewAllLeads(user.role)) return true;
  if (!dbUserId) return false;
  // AGENT: only own leads — never unassigned
  return lead.assignedToId === dbUserId;
}

/**
 * Contact access follows lead ownership (contacts have no assignee).
 * ADMIN/MANAGER/CONTACT_MANAGER: any org contact.
 * AGENT: contact must have ≥1 lead assigned to them (fail-closed if none).
 */
export function canViewContact(
  user: Pick<SessionUser, "role" | "id">,
  contactLeads: { assignedToId: string | null }[],
  dbUserId: string | null
): boolean {
  if (canViewAllLeads(user.role)) return true;
  if (!dbUserId) return false;
  return contactLeads.some((l) => l.assignedToId === dbUserId);
}

export function canViewCampaigns(role: UserRole): boolean {
  return can(role, "manage_campaigns");
}

export function canManageIntegrations(role: UserRole): boolean {
  return can(role, "manage_integrations");
}

export function canViewAnalytics(role: UserRole): boolean {
  return can(role, "view_analytics");
}

export function canManageUsers(role: UserRole): boolean {
  return can(role, "manage_users");
}

export function canManageSettings(role: UserRole): boolean {
  return can(role, "manage_settings");
}

export function canManageAssistant(role: UserRole): boolean {
  return can(role, "manage_assistant");
}

export function canViewAssistantCosts(role: UserRole): boolean {
  return can(role, "view_assistant_costs");
}

/** "Pendientes IA" page and suggestion decisions. */
export function canAccessAiPending(role: UserRole): boolean {
  return can(role, "view_ai_pending");
}

export function canViewManagerDashboard(role: UserRole): boolean {
  return can(role, "view_manager_dashboard");
}

/**
 * WhatsApp belongs to the contact: roles with `view_all_conversations` never
 * depend on `conversations.lead_id` ownership.
 */
export function canViewAllConversations(role: UserRole): boolean {
  return can(role, "view_all_conversations");
}

export function canViewConversation(
  user: Pick<SessionUser, "role">,
  conversation: { leadAssignedToId: string | null },
  dbUserId: string | null
): boolean {
  if (canViewAllConversations(user.role)) return true;
  if (!dbUserId) return false;
  return conversation.leadAssignedToId === dbUserId;
}

/** Sending messages/templates and taking a conversation require view + reply. */
export function canReplyConversation(
  user: Pick<SessionUser, "role">,
  conversation: { leadAssignedToId: string | null },
  dbUserId: string | null
): boolean {
  return (
    can(user.role, "reply_inbox") &&
    canViewConversation(user, conversation, dbUserId)
  );
}

/**
 * Handing a conversation back to the AI is an assistant operation: roles that
 * manage the assistant may do it anywhere; everyone else only on their own leads.
 */
export function canReturnConversationToAI(
  user: Pick<SessionUser, "role">,
  conversation: { leadAssignedToId: string | null },
  dbUserId: string | null
): boolean {
  if (!canViewConversation(user, conversation, dbUserId)) return false;
  if (canManageAssistant(user.role)) return true;
  return Boolean(dbUserId) && conversation.leadAssignedToId === dbUserId;
}

export function canViewTask(
  user: Pick<SessionUser, "role">,
  task: { assignedToId: string | null; leadAssignedToId?: string | null },
  dbUserId: string | null
): boolean {
  if (canViewAllLeads(user.role)) return true;
  if (!dbUserId) return false;
  // AGENT: only tasks assigned to them
  return task.assignedToId === dbUserId;
}

export function canAssignTaskToOthers(role: UserRole): boolean {
  return can(role, "assign_tasks");
}

export function isAgent(role: UserRole): boolean {
  return role === "AGENT";
}

/**
 * Client health data (preexistencias): roles with `view_health_data`, and an
 * AGENT only on opportunities assigned to them. Never CONTACT_MANAGER.
 */
export function canViewHealthData(
  session: Pick<SessionUser, "role" | "id">,
  lead: { assignedToId: string | null },
  dbUserId: string | null
): boolean {
  if (!can(session.role, "view_health_data")) return false;
  if (session.role !== "AGENT") return true;
  if (!dbUserId) return false;
  return lead.assignedToId === dbUserId;
}

/** Catalog of prepagas/plans and email templates: same as organization settings. */
export function canManageCatalog(role: UserRole): boolean {
  return can(role, "manage_settings");
}
