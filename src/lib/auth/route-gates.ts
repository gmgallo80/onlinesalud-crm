import { withBase } from "@/lib/base-path";
const PUBLIC_PATHS = [
  "/",
  "/login",
  "/legal",
  "/api/health",
  "/api/tracking",
  "/api/leads/public",
];

export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.some((p) => pathname === p)) return true;
  if (pathname.startsWith("/legal/")) return true;
  if (pathname.startsWith("/api/webhooks/")) return true;
  if (pathname.startsWith("/api/auth")) return true;
  if (pathname.startsWith("/api/dev/")) return true;
  return false;
}

export function isProtectedPath(pathname: string): boolean {
  return (
    pathname.startsWith("/admin") ||
    pathname.startsWith("/api/admin") ||
    pathname.startsWith("/api/integrations")
  );
}

/**
 * Next relativizes a proxy redirect only when its origin equals the incoming
 * request's, so `requestOrigin` must be that origin (never AUTH_URL or the
 * public host). The browser then resolves `/login` against its own origin.
 */
export function unauthorizedLoginUrl(requestOrigin: string): URL {
  const url = new URL(withBase("/login"), requestOrigin);
  url.searchParams.set("error", "unauthorized");
  return url;
}

/**
 * Single decision used by proxy — kept pure for regression tests.
 * Demo is never true in production (caller forces false).
 */
export function decideProxyAccess(input: {
  pathname: string;
  hasAuthJsSession: boolean;
  hasDemoSession: boolean;
}): "next" | "login" {
  if (isPublicPath(input.pathname) || !isProtectedPath(input.pathname)) {
    return "next";
  }
  if (input.hasAuthJsSession || input.hasDemoSession) return "next";
  return "login";
}
