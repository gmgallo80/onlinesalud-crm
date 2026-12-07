import { NextRequest, type NextFetchEvent } from "next/server";
import { getRelativeURL } from "next/dist/shared/lib/router/utils/relativize-url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { unauthorizedLoginUrl } from "@/lib/auth/route-gates";
import { proxy } from "@/proxy";

const event = { waitUntil: () => {} } as unknown as NextFetchEvent;

/** Request as Next builds it behind Passenger: internal URL, public Host. */
function internalRequest(path: string, proto: "https" | "http" = "https") {
  return new NextRequest(`${proto}://localhost:3000${path}`, {
    headers: {
      host: "crm.onlinesalud.com.ar",
      "x-forwarded-host": "crm.onlinesalud.com.ar",
      "x-forwarded-proto": proto,
    },
  });
}

/** What Next's proxy adapter sends to the client (`server/web/adapter.js`). */
async function clientLocation(req: NextRequest): Promise<string | null> {
  const res = await proxy(req, event);
  const location = res?.headers.get("location");
  return location ? getRelativeURL(location, req.url) : null;
}

describe("proxy login redirect behind a reverse proxy", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "test-secret-for-proxy-redirect-tests-0123456789");
    vi.stubEnv("AUTH_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "");
    delete process.env.AUTH_URL;
    delete process.env.NEXTAUTH_URL;
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["no AUTH_URL", undefined],
    ["AUTH_URL pointing at the internal listener", "http://localhost:3000"],
    ["AUTH_URL with the public origin", "https://crm.onlinesalud.com.ar"],
  ])("%s: unauthenticated /admin → relative /login", async (_label, authUrl) => {
    if (authUrl) vi.stubEnv("AUTH_URL", authUrl);
    for (const proto of ["https", "http"] as const) {
      const location = await clientLocation(internalRequest("/admin/leads", proto));
      expect(location).toBe("/crm/login?error=unauthorized");
    }
  });

  it("NEXTAUTH_URL pointing at localhost cannot leak either", async () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    expect(await clientLocation(internalRequest("/admin"))).toBe("/crm/login?error=unauthorized");
  });

  it("public routes (login, logout endpoint) pass through without redirect", async () => {
    vi.stubEnv("AUTH_URL", "http://localhost:3000");
    expect(await clientLocation(internalRequest("/login"))).toBeNull();
    expect(await clientLocation(internalRequest("/api/auth/logout"))).toBeNull();
  });

  it("unauthorizedLoginUrl keeps the given origin and a fixed path", () => {
    const url = unauthorizedLoginUrl("https://localhost:3000");
    expect(url.href).toBe("https://localhost:3000/crm/login?error=unauthorized");
    expect(getRelativeURL(url, "https://localhost:3000/admin")).toBe("/crm/login?error=unauthorized");
  });
});
