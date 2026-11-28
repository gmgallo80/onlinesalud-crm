import { describe, expect, it } from "vitest";

import {
  decideProxyAccess,
  isProtectedPath,
  isPublicPath,
} from "@/lib/auth/route-gates";
import { canManageUsers, canViewAllLeads } from "@/lib/auth/policies";
import { can } from "@/lib/auth/permissions";

describe("proxy path gates", () => {
  it("marks admin and admin APIs as protected", () => {
    expect(isProtectedPath("/admin")).toBe(true);
    expect(isProtectedPath("/admin/users")).toBe(true);
    expect(isProtectedPath("/api/admin/users")).toBe(true);
    expect(isProtectedPath("/api/integrations/google-ads/sync")).toBe(true);
    expect(isProtectedPath("/admin/agenda")).toBe(true);
    expect(isProtectedPath("/api/integrations/google-calendar/connect")).toBe(true);
    expect(isProtectedPath("/api/integrations/google-calendar/callback")).toBe(true);
    expect(isPublicPath("/api/integrations/google-calendar/callback")).toBe(false);
  });

  it("keeps the Google Calendar notification endpoint public (authenticated by channel token)", () => {
    expect(isPublicPath("/api/webhooks/google-calendar")).toBe(true);
  });

  it("keeps login and auth APIs public (breaks redirect loops)", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/auth/session")).toBe(true);
    expect(isPublicPath("/api/auth/csrf")).toBe(true);
    expect(isPublicPath("/api/auth/callback/credentials")).toBe(true);
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/api/webhooks/whatsapp")).toBe(true);
  });

  it("does not treat /login as protected", () => {
    expect(isProtectedPath("/login")).toBe(false);
    expect(isPublicPath("/login")).toBe(true);
  });
});

describe("auth session gate decisions (redirect-loop regression)", () => {
  it("Caso 1: sin sesión GET /admin → login", () => {
    expect(
      decideProxyAccess({
        pathname: "/admin",
        hasAuthJsSession: false,
        hasDemoSession: false,
      })
    ).toBe("login");
  });

  it("Caso 2: sesión Auth.js GET /admin → next", () => {
    expect(
      decideProxyAccess({
        pathname: "/admin",
        hasAuthJsSession: true,
        hasDemoSession: false,
      })
    ).toBe("next");
  });

  it("Caso 3: autenticado abre /login → proxy next; /admin → next (no loop)", () => {
    expect(
      decideProxyAccess({
        pathname: "/login",
        hasAuthJsSession: true,
        hasDemoSession: false,
      })
    ).toBe("next");
    expect(
      decideProxyAccess({
        pathname: "/admin",
        hasAuthJsSession: true,
        hasDemoSession: false,
      })
    ).toBe("next");
  });

  it("Caso 4 conceptual: sin sesión permanece fuera de /admin", () => {
    expect(
      decideProxyAccess({
        pathname: "/admin",
        hasAuthJsSession: false,
        hasDemoSession: false,
      })
    ).toBe("login");
  });

  it("demo session allows /admin only when caller enables it (dev)", () => {
    expect(
      decideProxyAccess({
        pathname: "/admin",
        hasAuthJsSession: false,
        hasDemoSession: true,
      })
    ).toBe("next");
  });
});

describe("role authorization preserved", () => {
  it("Caso 6: AGENT cannot manage users or all leads", () => {
    expect(canManageUsers("AGENT")).toBe(false);
    expect(canViewAllLeads("AGENT")).toBe(false);
    expect(can("AGENT", "view_inbox")).toBe(true);
  });

  it("Caso 7: ADMIN can access users and all leads", () => {
    expect(canManageUsers("ADMIN")).toBe(true);
    expect(canViewAllLeads("ADMIN")).toBe(true);
  });
});
