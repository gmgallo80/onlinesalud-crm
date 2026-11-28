/**
 * Server-side gates for modules outside CONTACT_MANAGER scope. Hiding nav
 * items is not authorization: pages, API routes and server actions must
 * refuse the role on direct access.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionUser, UserRole } from "@/lib/auth/types";

const getSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({ getSession }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function sessionFor(role: UserRole): SessionUser {
  return {
    id: `demo-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@onlinesalud.test`,
    fullName: role,
    role,
    organizationId: "org-test",
    organizationSlug: "onlinesalud",
  };
}

const FORBIDDEN = "REDIRECT:/admin?error=forbidden";
const pageProps = {
  params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000999" }),
  searchParams: Promise.resolve({}),
};

type PageModule = { default: (props: typeof pageProps) => Promise<unknown> };

const RESTRICTED_PAGES: [string, () => Promise<PageModule>, UserRole[]][] = [
  ["/admin/campaigns", () => import("@/app/admin/campaigns/page") as Promise<PageModule>, ["CONTACT_MANAGER", "AGENT"]],
  ["/admin/campaigns/[id]", () => import("@/app/admin/campaigns/[id]/page") as Promise<PageModule>, ["CONTACT_MANAGER", "AGENT"]],
  ["/admin/users", () => import("@/app/admin/users/page") as Promise<PageModule>, ["MANAGER", "CONTACT_MANAGER", "AGENT"]],
  ["/admin/settings", () => import("@/app/admin/settings/page") as Promise<PageModule>, ["CONTACT_MANAGER", "AGENT"]],
  ["/admin/settings/assistant", () => import("@/app/admin/settings/assistant/page") as Promise<PageModule>, ["CONTACT_MANAGER", "AGENT"]],
  ["/admin/assistant/pending", () => import("@/app/admin/assistant/pending/page") as Promise<PageModule>, ["CONTACT_MANAGER"]],
];

beforeEach(() => {
  getSession.mockReset();
});

describe("restricted pages redirect out-of-scope roles", () => {
  for (const [path, load, denied] of RESTRICTED_PAGES) {
    for (const role of denied) {
      it(`${role} → ${path} is forbidden`, async () => {
        getSession.mockResolvedValue(sessionFor(role));
        const { default: Page } = await load();
        await expect(Page(pageProps)).rejects.toThrow(FORBIDDEN);
      });
    }
  }

  it("anonymous users are sent to /login", async () => {
    getSession.mockResolvedValue(null);
    const { default: Page } = await import("@/app/admin/campaigns/page");
    await expect(Page(pageProps as never)).rejects.toThrow("REDIRECT:/login");
  });
});

describe("CONTACT_MANAGER opens its commercial modules", () => {
  const ALLOWED_PAGES: [string, () => Promise<PageModule>][] = [
    ["Panel /admin", () => import("@/app/admin/page") as Promise<PageModule>],
    ["Leads /admin/leads", () => import("@/app/admin/leads/page") as Promise<PageModule>],
    ["Pipeline /admin/pipeline", () => import("@/app/admin/pipeline/page") as Promise<PageModule>],
    ["Bandeja /admin/inbox", () => import("@/app/admin/inbox/page") as Promise<PageModule>],
    ["Tareas /admin/tasks", () => import("@/app/admin/tasks/page") as Promise<PageModule>],
  ];

  for (const [name, load] of ALLOWED_PAGES) {
    it(`${name} renders without redirect`, async () => {
      getSession.mockResolvedValue(sessionFor("CONTACT_MANAGER"));
      const { default: Page } = await load();
      await expect(Page(pageProps)).resolves.toBeTruthy();
    });
  }
});

describe("forbidden notice on /admin", () => {
  function containsType(node: unknown, type: unknown): boolean {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some((n) => containsType(n, type));
    const el = node as { type?: unknown; props?: { children?: unknown } };
    return el.type === type || containsType(el.props?.children, type);
  }

  const render = async (searchParams: Record<string, string>) => {
    getSession.mockResolvedValue(sessionFor("CONTACT_MANAGER"));
    const { default: Page } = await import("@/app/admin/page");
    return Page({ searchParams: Promise.resolve(searchParams) });
  };

  it("is shown after a forbidden redirect", async () => {
    const { ForbiddenNotice } = await import("@/components/admin/forbidden-notice");
    expect(containsType(await render({ error: "forbidden" }), ForbiddenNotice)).toBe(true);
  });

  it("is absent otherwise", async () => {
    const { ForbiddenNotice } = await import("@/components/admin/forbidden-notice");
    expect(containsType(await render({}), ForbiddenNotice)).toBe(false);
    expect(containsType(await render({ error: "other" }), ForbiddenNotice)).toBe(false);
  });
});

describe("restricted API routes answer 403 to CONTACT_MANAGER", () => {
  const routes: [string, () => Promise<Response>][] = [
    [
      "GET /api/admin/campaigns",
      async () =>
        (await import("@/app/api/admin/campaigns/route")).GET(
          new Request("http://localhost/api/admin/campaigns")
        ),
    ],
    ["GET /api/admin/users", async () => (await import("@/app/api/admin/users/route")).GET()],
    [
      "POST /api/integrations/meta-ads/sync",
      async () => (await import("@/app/api/integrations/meta-ads/sync/route")).POST(),
    ],
    [
      "POST /api/integrations/google-ads/sync",
      async () => (await import("@/app/api/integrations/google-ads/sync/route")).POST(),
    ],
  ];

  for (const [name, call] of routes) {
    it(name, async () => {
      getSession.mockResolvedValue(sessionFor("CONTACT_MANAGER"));
      const res = await call();
      expect(res.status).toBe(403);
    });
  }

  it("anonymous callers get 401", async () => {
    getSession.mockResolvedValue(null);
    const { GET } = await import("@/app/api/admin/users/route");
    expect((await GET()).status).toBe(401);
  });
});

describe("restricted server actions refuse CONTACT_MANAGER", () => {
  beforeEach(() => {
    getSession.mockResolvedValue(sessionFor("CONTACT_MANAGER"));
  });

  it("campaign spend", async () => {
    const { addCampaignSpend } = await import("@/features/campaigns/actions");
    expect(await addCampaignSpend({ campaignId: "c1", amount: 10 })).toEqual({
      ok: false,
      error: "Acceso denegado",
    });
  });

  it("user CRUD, role changes and password resets", async () => {
    const users = await import("@/features/users/actions");
    const denied = { ok: false, error: "Acceso denegado" };
    expect(await users.listUsersAction()).toEqual(denied);
    expect(
      await users.createUserAction({
        fullName: "X",
        email: "x@onlinesalud.test",
        password: "longenough",
        role: "ADMIN",
      })
    ).toEqual(denied);
    expect(
      await users.updateUserAction({
        userId: "u1",
        fullName: "X",
        email: "x@onlinesalud.test",
        role: "ADMIN",
        isActive: true,
      })
    ).toEqual(denied);
    expect(
      await users.resetPasswordAction({ userId: "u1", newPassword: "longenough" })
    ).toEqual(denied);
  });

  it("assistant, KB, simulator and AI pending decisions", async () => {
    const ai = await import("@/features/assistant/actions");
    const denied = { ok: false, error: "Sin permiso" };
    expect(await ai.saveAssistantSettingsAction({})).toEqual(denied);
    expect(await ai.createKbCategoryAction({ name: "x", slug: "x" })).toEqual(denied);
    expect(await ai.createKbDocumentAction({ title: "x", body: "x" })).toEqual(denied);
    expect(
      await ai.updateKbDocumentAction({ documentId: "d1", expectedVersion: 1 })
    ).toEqual(denied);
    expect(
      await ai.changeKbDocumentStatusAction({
        documentId: "d1",
        status: "ACTIVE",
        expectedVersion: 1,
      })
    ).toEqual(denied);
    expect(await ai.getKbDocumentDetailAction("d1")).toEqual(denied);
    expect(
      await ai.decideSuggestionAction({ suggestionId: "s1", decision: "USED" })
    ).toEqual(denied);
    expect(
      await ai.simulateAssistantAction({ messageType: "text", text: "hola" } as never)
    ).toEqual(denied);
  });
});
