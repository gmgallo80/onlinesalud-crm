import type { UserRole } from "@/lib/auth/types";
import { USER_ROLE_LABELS } from "@/types";

export type PermissionAction =
  | "view_dashboard"
  | "view_manager_dashboard"
  | "view_analytics"
  | "manage_leads"
  | "manage_all_leads"
  | "assign_leads"
  | "assign_tasks"
  | "manage_campaigns"
  | "manage_integrations"
  | "manage_settings"
  | "manage_users"
  | "manage_assistant"
  | "view_assistant_costs"
  | "view_ai_pending"
  | "view_inbox"
  | "view_all_conversations"
  | "reply_inbox"
  /** Preexistencias (client health data). AGENT only on own opportunities. */
  | "view_health_data";

const ALL_ACTIONS: PermissionAction[] = [
  "view_dashboard",
  "view_manager_dashboard",
  "view_analytics",
  "manage_leads",
  "manage_all_leads",
  "assign_leads",
  "assign_tasks",
  "manage_campaigns",
  "manage_integrations",
  "manage_settings",
  "manage_users",
  "manage_assistant",
  "view_assistant_costs",
  "view_ai_pending",
  "view_inbox",
  "view_all_conversations",
  "reply_inbox",
  "view_health_data",
];

/**
 * CONTACT_MANAGER is operational coordination of leads/contacts/inbox: it sees
 * and assigns everything commercial, but never campaigns, integrations,
 * settings, team or the AI assistant. It is not an alias of MANAGER.
 * It does not see client health data either (need to know).
 */
const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionAction>> = {
  ADMIN: new Set(ALL_ACTIONS),
  MANAGER: new Set(
    ALL_ACTIONS.filter((action) => action !== "manage_users")
  ),
  CONTACT_MANAGER: new Set([
    "view_dashboard",
    "view_manager_dashboard",
    "manage_leads",
    "manage_all_leads",
    "assign_leads",
    "assign_tasks",
    "view_inbox",
    "view_all_conversations",
    "reply_inbox",
  ]),
  AGENT: new Set([
    "view_dashboard",
    "manage_leads",
    "view_ai_pending",
    "view_inbox",
    "reply_inbox",
    "view_health_data",
  ]),
};

export function can(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export function permissionsFor(role: UserRole): PermissionAction[] {
  return ALL_ACTIONS.filter((action) => can(role, action));
}

export const ROLE_LABELS: Record<UserRole, string> = USER_ROLE_LABELS;
