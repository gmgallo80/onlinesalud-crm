import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import type { SessionUser, UserRole } from "@/lib/auth/types";

export class UnauthorizedError extends Error {
  constructor(message = "No autorizado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class ForbiddenError extends Error {
  constructor(message = "Acceso denegado") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export async function requireAuth(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

/**
 * Page gate driven by a policy from `policies.ts`. Denied users land on
 * `/admin?error=forbidden`.
 */
export async function requireCapability(
  allowed: (role: UserRole) => boolean
): Promise<SessionUser> {
  const session = await requireAuth();
  if (!allowed(session.role)) {
    redirect("/admin?error=forbidden");
  }
  return session;
}

export async function requireAuthOrThrow(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

/** API route / server action gate driven by a policy from `policies.ts`. */
export async function requireCapabilityOrThrow(
  allowed: (role: UserRole) => boolean
): Promise<SessionUser> {
  const session = await requireAuthOrThrow();
  if (!allowed(session.role)) {
    throw new ForbiddenError();
  }
  return session;
}
