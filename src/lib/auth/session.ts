import { cookies } from "next/headers";

import { auth, signOut as authSignOut } from "@/auth";
import {
  signSessionPayload,
  verifySessionCookie,
} from "@/lib/auth/cookie-sign";
import { DEMO_COOKIE_NAME, type SessionUser } from "@/lib/auth/types";
import { env, isDemoAuthAllowed } from "@/lib/env";

const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export async function createDemoSession(user: SessionUser): Promise<void> {
  if (!isDemoAuthAllowed()) {
    throw new Error("Demo auth is disabled");
  }

  const cookieStore = await cookies();
  const value = await signSessionPayload(user, env.DEMO_AUTH_SECRET);

  cookieStore.set(DEMO_COOKIE_NAME, value, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function destroyDemoSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(DEMO_COOKIE_NAME);
}

async function getDemoSession(): Promise<SessionUser | null> {
  if (!isDemoAuthAllowed()) return null;

  const cookieStore = await cookies();
  const raw = cookieStore.get(DEMO_COOKIE_NAME)?.value;
  if (!raw) return null;

  return verifySessionCookie(raw, env.DEMO_AUTH_SECRET);
}

async function getAuthJsSession(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  return {
    id: session.user.id,
    email: session.user.email,
    fullName: session.user.fullName || session.user.name || session.user.email,
    role: session.user.role,
    organizationId: session.user.organizationId,
    organizationSlug: session.user.organizationSlug,
  };
}

export async function getSession(): Promise<SessionUser | null> {
  const demoSession = await getDemoSession();
  if (demoSession) return demoSession;

  return getAuthJsSession();
}

export async function destroyAllSessions(): Promise<void> {
  await destroyDemoSession();
  try {
    await authSignOut({ redirect: false });
  } catch {
    // no active Auth.js session
  }
}

export function buildDemoUser(role: SessionUser["role"]): SessionUser {
  const slug = env.NEXT_PUBLIC_ORG_SLUG;
  const profiles: Record<SessionUser["role"], Omit<SessionUser, "role">> = {
    ADMIN: {
      id: "demo-admin",
      email: "admin@onlinesalud.demo",
      fullName: "Admin Demo",
      organizationId: "org-onlinesalud",
      organizationSlug: slug,
    },
    MANAGER: {
      id: "demo-manager",
      email: "manager@onlinesalud.demo",
      fullName: "Gerente Comercial",
      organizationId: "org-onlinesalud",
      organizationSlug: slug,
    },
    CONTACT_MANAGER: {
      id: "demo-contact-manager",
      email: "contactos@onlinesalud.demo",
      fullName: "Manager de Contactos Demo",
      organizationId: "org-onlinesalud",
      organizationSlug: slug,
    },
    AGENT: {
      id: "demo-agent",
      email: "agente@onlinesalud.demo",
      fullName: "Agente Demo",
      organizationId: "org-onlinesalud",
      organizationSlug: slug,
    },
  };

  return { ...profiles[role], role };
}

export { DEMO_COOKIE_NAME, SESSION_MAX_AGE };
