import { withBase } from "@/lib/base-path";
export const LOGIN_PATH = withBase("/login");

/**
 * 303 to the login page with a relative Location.
 *
 * Behind Plesk/Passenger, `request.url` in route handlers is built from the
 * internal listener (`http://localhost:3000`), not the public host, and Next
 * only relativizes redirects issued from the proxy. A relative Location is
 * resolved by the browser against the public origin it used. The target is
 * fixed: no callbackUrl or Host header can turn it into an external redirect.
 */
export function logoutRedirectResponse(): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: LOGIN_PATH, "Cache-Control": "no-store" },
  });
}
