import NextAuth, { type NextAuthRequest } from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { authConfig } from "@/auth.config";
import { verifySessionCookie } from "@/lib/auth/cookie-sign";
import { decideProxyAccess, unauthorizedLoginUrl } from "@/lib/auth/route-gates";
import { DEMO_COOKIE_NAME } from "@/lib/auth/types";

/**
 * Edge-compatible Auth.js instance (no Credentials/DB).
 * `req.auth` is the same JWT session Auth.js issues after Credentials login.
 * Do NOT re-parse cookies with `getToken()` here.
 */
const { auth } = NextAuth(authConfig);

async function hasDemoSession(
  request: Request & {
    cookies: { get: (name: string) => { value: string } | undefined };
  }
): Promise<boolean> {
  if (process.env.NODE_ENV === "production") return false;
  if (
    process.env.DEMO_AUTH_ENABLED !== "true" &&
    process.env.DEMO_AUTH_ENABLED !== "1"
  ) {
    return false;
  }

  const raw = request.cookies.get(DEMO_COOKIE_NAME)?.value;
  if (!raw) return false;

  const secret =
    process.env.DEMO_AUTH_SECRET ?? "onlinesalud-demo-secret-change-me";
  const user = await verifySessionCookie(raw, secret);
  return user !== null;
}

type AuthMiddleware = (req: NextAuthRequest, event: NextFetchEvent) => Promise<Response>;

function sessionGate(requestOrigin: string): AuthMiddleware {
  return async (req) => {
    const hasAuthJsSession = Boolean(req.auth?.user);
    const hasDemo = await hasDemoSession(req);

    const decision = decideProxyAccess({
      pathname: req.nextUrl.pathname,
      hasAuthJsSession,
      hasDemoSession: hasDemo,
    });

    if (decision === "next") {
      return NextResponse.next();
    }

    return NextResponse.redirect(unauthorizedLoginUrl(requestOrigin));
  };
}

/**
 * Next.js 16 proxy (middleware replacement).
 * Wrapped with Auth.js `auth()` — single session source of truth.
 * Inside `auth()`, `req.nextUrl` is rebased onto AUTH_URL/NEXTAUTH_URL when
 * set, so the redirect origin comes from the untouched incoming request.
 */
export function proxy(request: NextRequest, event: NextFetchEvent) {
  return auth(sessionGate(request.nextUrl.origin))(request, event);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
