import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { destroyAllSessions } = vi.hoisted(() => ({
  destroyAllSessions: vi.fn(async () => {}),
}));
vi.mock("@/lib/auth/session", () => ({ destroyAllSessions }));

import { POST } from "@/app/api/auth/logout/route";
import { AdminHeader } from "@/components/admin/header";
import { LogoutButton } from "@/components/admin/logout-button";
import {
  createLogoutSubmitHandler,
  LOGOUT_ENDPOINT,
  performLogout,
  type LogoutDeps,
} from "@/lib/auth/logout-client";

const PUBLIC_ORIGIN = "https://crm.onlinesalud.com.ar";
const INTERNAL_ORIGIN = "http://localhost:3000";

/**
 * Plesk/Passenger topology: the browser talks to the public origin, Next sees
 * the internal listener. `rewriteLocation` simulates an edge (or a stale
 * handler) that answers with an absolute upstream URL.
 */
function reverseProxyFetch(rewriteLocation?: string) {
  return vi.fn<LogoutDeps["fetch"]>(async (input, init) => {
    expect(input.startsWith("/")).toBe(true);
    const upstream = new Request(`${INTERNAL_ORIGIN}${input}`, {
      method: init.method,
      headers: {
        host: "crm.onlinesalud.com.ar",
        "x-forwarded-host": "crm.onlinesalud.com.ar",
        "x-forwarded-proto": "https",
        origin: PUBLIC_ORIGIN,
        referer: `${PUBLIC_ORIGIN}/admin/leads`,
      },
    });
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(upstream);
    const headers = new Headers(res.headers);
    if (rewriteLocation) headers.set("location", rewriteLocation);
    return new Response(null, { status: res.status, headers });
  });
}

/** Mirrors `window.location.replace` resolving against the page's origin. */
function browserNavigator() {
  const visited: string[] = [];
  return {
    visited,
    navigate: (path: string) => {
      visited.push(new URL(path, `${PUBLIC_ORIGIN}/admin/leads`).href);
    },
  };
}

describe("Salir: client logout flow", () => {
  beforeEach(() => destroyAllSessions.mockClear());

  it("POSTs to the logout endpoint without following redirects, then goes to /login", async () => {
    const fetch = reverseProxyFetch();
    const navigate = vi.fn();
    await performLogout({ fetch, navigate });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(LOGOUT_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "manual",
    });
    expect(destroyAllSessions).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/crm/login");
  });

  it("reverse proxy: internal localhost:3000, public host → lands on the public /login", async () => {
    const fetch = reverseProxyFetch();
    const browser = browserNavigator();
    await performLogout({ fetch, navigate: browser.navigate });

    const res = await fetch.mock.results[0].value;
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/crm/login");
    expect(browser.visited).toEqual([`${PUBLIC_ORIGIN}/login`]);
    expect(browser.visited.join()).not.toMatch(/localhost|127\.0\.0\.1|:3000/);
  });

  it("never follows an absolute upstream Location (edge rewrite or stale handler)", async () => {
    const fetch = reverseProxyFetch(`${INTERNAL_ORIGIN}/login`);
    const browser = browserNavigator();
    await performLogout({ fetch, navigate: browser.navigate });

    expect(destroyAllSessions).toHaveBeenCalledTimes(1);
    expect(browser.visited).toEqual([`${PUBLIC_ORIGIN}/login`]);
  });

  it("still navigates to /login when the request fails (the page re-checks the session)", async () => {
    const browser = browserNavigator();
    await performLogout({
      fetch: async () => {
        throw new TypeError("network down");
      },
      navigate: browser.navigate,
    });
    expect(browser.visited).toEqual([`${PUBLIC_ORIGIN}/login`]);
  });

  it("submit handler prevents the native POST and ignores double submits", async () => {
    const fetch = reverseProxyFetch();
    const navigate = vi.fn();
    const onSubmit = createLogoutSubmitHandler({ fetch, navigate });
    const event = { preventDefault: vi.fn() };

    await Promise.all([onSubmit(event), onSubmit(event)]);

    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/crm/login");
  });
});

describe("Salir: rendered markup", () => {
  it("LogoutButton keeps a relative native POST fallback", () => {
    const html = renderToStaticMarkup(createElement(LogoutButton));
    expect(html).toContain('action="/crm/api/auth/logout"');
    expect(html).toContain('method="post"');
    expect(html).toContain('type="submit"');
    expect(html).toContain("Salir");
    expect(html).not.toMatch(/action="[^"]*:\/\/|localhost/);
  });

  it("the admin header renders exactly one logout control", () => {
    const html = renderToStaticMarkup(
      createElement(AdminHeader, {
        user: {
          id: "00000000-0000-0000-0000-000000000001",
          email: "agente@onlinesalud.demo",
          fullName: "Agente Demo",
          role: "AGENT",
          organizationId: "00000000-0000-0000-0000-000000000002",
          organizationSlug: "onlinesalud",
        },
      })
    );
    expect(html.match(/action="\/api\/auth\/logout"/g)).toHaveLength(1);
    expect(html).not.toMatch(/localhost/);
  });
});
