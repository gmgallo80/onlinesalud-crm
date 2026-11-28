export const USER_ROLES = [
  "ADMIN",
  "MANAGER",
  "CONTACT_MANAGER",
  "AGENT",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  organizationId: string;
  organizationSlug: string;
}

export const DEMO_COOKIE_NAME = "onlinesalud_demo_session";
