import { describe, expect, it } from "vitest";

import { buildEventBody } from "@/features/agenda/google-event";

import { readGoogleCalendarConfig, SCOPE_CALENDAR_APP } from "../config";
import { pkceChallenge, seal, sha256, unseal } from "../crypto";
import { createLiveGoogleCalendarApi } from "../live-api";
import { buildAuthorizationUrl, GoogleIdentityError, verifyIdentityClaims } from "../oauth";
import { GoogleApiError } from "../types";
import { idToken, TEST_CONFIG } from "./fake-google";

const NOW = new Date("2026-10-15T12:00:00Z");
const base = {
  iss: "https://accounts.google.com",
  aud: TEST_CONFIG.clientId,
  exp: Math.floor(NOW.getTime() / 1000) + 600,
  nonce: "n-123",
  sub: "1234567890",
  email: "Agente@OnlineSalud.com.ar",
  email_verified: true,
  hd: "onlinesalud.com.ar",
};
const expected = { clientId: TEST_CONFIG.clientId, nonceHash: sha256("n-123"), domain: "onlinesalud.com.ar", now: NOW };

describe("ID token claims", () => {
  it("accepts a verified Workspace identity and normalises the email", () => {
    expect(verifyIdentityClaims(idToken(base), expected)).toEqual({ sub: "1234567890", email: "agente@onlinesalud.com.ar" });
  });

  it.each([
    ["issuer", { iss: "https://evil.example" }, "INVALID_TOKEN"],
    ["audience", { aud: "other-client" }, "INVALID_TOKEN"],
    ["expiry", { exp: Math.floor(NOW.getTime() / 1000) - 1 }, "INVALID_TOKEN"],
    ["nonce", { nonce: "replayed" }, "INVALID_TOKEN"],
    ["missing hd (consumer account)", { hd: undefined, email: "agente@gmail.com" }, "WRONG_DOMAIN"],
    ["hd of another org", { hd: "otra.com" }, "WRONG_DOMAIN"],
    ["email outside the domain", { email: "agente@onlinesalud.com.ar.evil.com" }, "WRONG_DOMAIN"],
    ["unverified email", { email_verified: false }, "UNVERIFIED_EMAIL"],
  ])("rejects a wrong %s", (_label, patch, code) => {
    expect(() => verifyIdentityClaims(idToken({ ...base, ...patch }), expected)).toThrow(new GoogleIdentityError(code as never));
  });

  it("rejects missing or malformed tokens", () => {
    expect(() => verifyIdentityClaims(undefined, expected)).toThrow(GoogleIdentityError);
    expect(() => verifyIdentityClaims("not.a.jwt", expected)).toThrow(GoogleIdentityError);
  });
});

describe("authorization URL", () => {
  it("asks for offline access, PKCE S256 and only the minimal scopes", () => {
    const url = new URL(
      buildAuthorizationUrl({
        clientId: "cid",
        redirectUri: TEST_CONFIG.redirectUri,
        scopes: ["openid", "email", SCOPE_CALENDAR_APP],
        state: "s",
        codeChallenge: pkceChallenge("verifier"),
        nonce: "n",
        domain: "onlinesalud.com.ar",
      })
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      access_type: "offline",
      code_challenge_method: "S256",
      response_type: "code",
      include_granted_scopes: "true",
      scope: `openid email ${SCOPE_CALENDAR_APP}`,
      hd: "onlinesalud.com.ar",
    });
    expect(url.searchParams.get("scope")).not.toMatch(/auth\/calendar(\s|$)|calendar\.events(\s|$)|calendar\.readonly/);
  });
});

describe("token sealing and configuration", () => {
  it("round-trips with the right key only and detects tampering", () => {
    const sealed = seal("1//refresh-token", TEST_CONFIG.tokenKey);
    expect(sealed).not.toContain("refresh");
    expect(unseal(sealed, TEST_CONFIG.tokenKey)).toBe("1//refresh-token");
    expect(unseal(sealed, Buffer.alloc(32, 9).toString("base64"))).toBeNull();
    const parts = sealed.split(".");
    const tag = Buffer.from(parts[3], "base64url");
    tag[0] ^= 1; // Guaranteed byte change; replacing a base64 suffix can leave the same bytes.
    parts[3] = tag.toString("base64url");
    expect(unseal(parts.join("."), TEST_CONFIG.tokenKey)).toBeNull();
  });

  it("reports missing variables by name and derives the redirect URI", () => {
    const ok = readGoogleCalendarConfig({
      GOOGLE_CALENDAR_CLIENT_ID: "id",
      GOOGLE_CALENDAR_CLIENT_SECRET: "secret",
      GOOGLE_CALENDAR_TOKEN_KEY: TEST_CONFIG.tokenKey,
      GOOGLE_CALENDAR_ALLOWED_DOMAIN: "onlinesalud.com.ar",
      GOOGLE_CALENDAR_PUSH_ENABLED: true,
      NEXT_PUBLIC_APP_URL: "https://crm.onlinesalud.com.ar/",
    });
    expect(ok.ok && ok.config.redirectUri).toBe("https://crm.onlinesalud.com.ar/api/integrations/google-calendar/callback");
    expect(ok.ok && ok.config.webhookUrl).toBe("https://crm.onlinesalud.com.ar/api/webhooks/google-calendar");
    const http = readGoogleCalendarConfig({ ...{ GOOGLE_CALENDAR_CLIENT_ID: "id", GOOGLE_CALENDAR_CLIENT_SECRET: "s", GOOGLE_CALENDAR_TOKEN_KEY: TEST_CONFIG.tokenKey }, GOOGLE_CALENDAR_ALLOWED_DOMAIN: "onlinesalud.com.ar", GOOGLE_CALENDAR_PUSH_ENABLED: true, NEXT_PUBLIC_APP_URL: "http://localhost:3000" });
    expect(http.ok && http.config.webhookUrl).toBeNull();
    expect(readGoogleCalendarConfig({ GOOGLE_CALENDAR_TOKEN_KEY: "short", GOOGLE_CALENDAR_ALLOWED_DOMAIN: "x", NEXT_PUBLIC_APP_URL: "" })).toEqual({
      ok: false,
      missing: ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET", "GOOGLE_CALENDAR_TOKEN_KEY", "GOOGLE_CALENDAR_ALLOWED_DOMAIN"],
    });
  });
});

describe("live client (simulated HTTP)", () => {
  function api(status: number, body: unknown, capture: { url?: string; init?: RequestInit } = {}) {
    return createLiveGoogleCalendarApi(TEST_CONFIG, (async (url: string, init: RequestInit) => {
      capture.url = url;
      capture.init = init;
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    }) as unknown as typeof fetch);
  }
  const err = (reason: string, status: number) => ({ error: { code: status, errors: [{ reason }] } });

  it.each([
    [401, err("authError", 401), "AUTH"],
    [403, err("rateLimitExceeded", 403), "RATE_LIMIT"],
    [403, err("userRateLimitExceeded", 403), "RATE_LIMIT"],
    [429, err("rateLimitExceeded", 429), "RATE_LIMIT"],
    [403, err("insufficientPermissions", 403), "SCOPE"],
    [403, err("forbidden", 403), "FORBIDDEN"],
    [404, err("notFound", 404), "NOT_FOUND"],
    [409, err("duplicate", 409), "CONFLICT"],
    [410, err("fullSyncRequired", 410), "GONE"],
    [412, err("conditionNotMet", 412), "PRECONDITION"],
    [503, err("backendError", 503), "SERVER"],
  ])("maps HTTP %s to %s", async (status, body, kind) => {
    await expect(api(status, body).getEvent("t", "cal", "evt")).rejects.toMatchObject({ kind });
  });

  it("maps a revoked refresh token to AUTH and bad client credentials to CONFIG", async () => {
    await expect(api(400, { error: "invalid_grant" }).refreshAccessToken("r")).rejects.toMatchObject({ kind: "AUTH" });
    await expect(api(401, { error: "invalid_client" }).refreshAccessToken("r")).rejects.toMatchObject({ kind: "CONFIG" });
  });

  it("treats network failures as retryable and never sends tokens in URLs", async () => {
    const failing = createLiveGoogleCalendarApi(TEST_CONFIG, (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    const e = await failing.getCalendar("t", "c").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GoogleApiError);
    expect((e as GoogleApiError).retryable).toBe(true);
    const capture: { url?: string; init?: RequestInit } = {};
    await api(200, { id: "e", etag: '"1"' }, capture).updateEvent("secret-access", "c@group.calendar.google.com", "evt", {} as never, '"0"');
    expect(capture.url).toBe("https://www.googleapis.com/calendar/v3/calendars/c%40group.calendar.google.com/events/evt?sendUpdates=none");
    expect(capture.url).not.toContain("secret-access");
    expect((capture.init?.headers as Record<string, string>)["If-Match"]).toBe('"0"');
  });

  it("writes silently and sends the body it was given, guests untouched", async () => {
    const seen: { method?: string; url: string; body?: string }[] = [];
    const client = createLiveGoogleCalendarApi(TEST_CONFIG, (async (url: string, init: RequestInit) => {
      seen.push({ method: init.method, url, body: init.body as string | undefined });
      return new Response(init.method === "DELETE" ? null : JSON.stringify({ id: "evt", etag: '"2"' }), { status: init.method === "DELETE" ? 204 : 200 });
    }) as unknown as typeof fetch);
    const body = {
      summary: "Reunión",
      status: "confirmed" as const,
      start: { dateTime: "2026-10-20T13:00:00.000Z" },
      end: { dateTime: "2026-10-20T14:00:00.000Z" },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 90 }] },
      attendees: [{ email: "socio@onlinesalud.com.ar" }],
      extendedProperties: { private: { crmAppointmentId: "a" } },
    };
    const appt = { id: "a", type: "MEETING" as const, status: "CONFIRMED" as const, title: "Reunión", startsAt: new Date(), endsAt: new Date(), location: null, version: 1 };
    await client.insertEvent("t", "cal", buildEventBody(appt, TEST_CONFIG.appUrl, "evt"));
    await client.updateEvent("t", "cal", "evt", body, '"1"');
    await client.deleteEvent("t", "cal", "evt");
    expect(seen.map((s) => [s.method, new URL(s.url).searchParams.get("sendUpdates")])).toEqual([
      ["POST", "none"],
      ["PUT", "none"],
      ["DELETE", "none"],
    ]);
    expect(JSON.parse(seen[0].body!)).not.toHaveProperty("attendees");
    expect(JSON.parse(seen[1].body!)).toEqual(body);
  });
});
