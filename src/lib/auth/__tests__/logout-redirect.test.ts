import { readFileSync } from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { destroyAllSessions } = vi.hoisted(() => ({
  destroyAllSessions: vi.fn(async () => {}),
}));
vi.mock("@/lib/auth/session", () => ({ destroyAllSessions }));

import { LOGIN_PATH, logoutRedirectResponse } from "@/lib/auth/logout-redirect";
import { POST } from "@/app/api/auth/logout/route";

type Handler = (req: Request) => Promise<Response>;

function postFrom(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { method: "POST", headers });
}

describe("logout redirect", () => {
  beforeEach(() => destroyAllSessions.mockClear());

  it("is a 303 to the relative /login path", () => {
    const res = logoutRedirectResponse();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/crm/login");
    expect(LOGIN_PATH).toBe("/crm/login");
  });

  it("production behind Passenger: internal localhost request URL never leaks", async () => {
    const res = await (POST as unknown as Handler)(
      postFrom("http://localhost:3000/api/auth/logout", {
        host: "crm.onlinesalud.com.ar",
        "x-forwarded-host": "crm.onlinesalud.com.ar",
        "x-forwarded-proto": "https",
      })
    );
    expect(destroyAllSessions).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(303);
    const location = res.headers.get("location")!;
    expect(location).toBe("/crm/login");
    expect(location).not.toMatch(/localhost|:\/\//);
  });

  it("local development gets the same relative target", async () => {
    const res = await (POST as unknown as Handler)(
      postFrom("http://localhost:3000/api/auth/logout")
    );
    expect(res.headers.get("location")).toBe("/crm/login");
  });

  it("ignores malicious Host headers and callbackUrl parameters (no open redirect)", async () => {
    const res = await (POST as unknown as Handler)(
      postFrom("https://evil.example/api/auth/logout?callbackUrl=https://evil.example/x", {
        host: "evil.example",
        "x-forwarded-host": "evil.example",
      })
    );
    expect(res.headers.get("location")).toBe("/crm/login");
  });

  it("the route never derives the target from request URL or env origins", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../../app/api/auth/logout/route.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/request\.url|req\.url|new URL|NEXT_PUBLIC_APP_URL|AUTH_URL|localhost/);
  });
});
