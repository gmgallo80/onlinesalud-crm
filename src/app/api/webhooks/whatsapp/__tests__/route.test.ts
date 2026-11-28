import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyToken = "test-verify-token";
const appSecret = "test-app-secret";
const PHONE_NUMBER_ID = "1335795489616096";

const processWhatsAppInbound = vi.fn();
const resolveOrganizationForWhatsApp = vi.fn();
const isDbConfigured = vi.fn(() => false);

vi.mock("@/db", () => ({
  db: { __tag: "mock-db" },
  isDbConfigured: () => isDbConfigured(),
}));

vi.mock("@/lib/env", () => ({
  env: {
    NODE_ENV: "test",
    WHATSAPP_MODE: "mock",
    WHATSAPP_VERIFY_TOKEN: "test-verify-token",
    META_APP_SECRET: "test-app-secret",
    WHATSAPP_PHONE_NUMBER_ID: "1335795489616096",
    WHATSAPP_ACCESS_TOKEN: undefined,
    NEXT_PUBLIC_ORG_SLUG: "onlinesalud",
  },
}));

vi.mock("@/services/whatsapp-inbound", async () => {
  const actual = await vi.importActual<
    typeof import("@/services/whatsapp-inbound")
  >("@/services/whatsapp-inbound");
  return {
    ...actual,
    processWhatsAppInbound: (...args: unknown[]) =>
      processWhatsAppInbound(...args),
  };
});

vi.mock("@/services/whatsapp-org", () => ({
  resolveOrganizationForWhatsApp: (...args: unknown[]) =>
    resolveOrganizationForWhatsApp(...args),
}));

vi.mock("@/integrations/whatsapp", async () => {
  const { MockWhatsAppClient } = await import(
    "@/integrations/whatsapp/mock-client"
  );
  const parse = await import("@/integrations/whatsapp/parse-cloud-payload");
  return {
    getWhatsAppClient: () => new MockWhatsAppClient("test-verify-token"),
    resolveWhatsAppAppSecret: () => "test-app-secret",
    extractWhatsAppPhoneNumberId: parse.extractWhatsAppPhoneNumberId,
  };
});

import { GET, POST } from "@/app/api/webhooks/whatsapp/route";
import { signMetaPayload } from "@/integrations/whatsapp/parse-cloud-payload";

function getReq(params: Record<string, string>) {
  const url = new URL("http://localhost/api/webhooks/whatsapp");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new NextRequest(url);
}

function postReq(body: string, headers?: Record<string, string>) {
  return new NextRequest("http://localhost/api/webhooks/whatsapp", {
    method: "POST",
    body,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Realistic Meta Cloud API inbound text webhook (messages field). */
function realisticTextPayload(opts?: {
  phoneNumberId?: string;
  from?: string;
  text?: string;
  waMessageId?: string;
  withStatusesOnly?: boolean;
}) {
  const phoneNumberId = opts?.phoneNumberId ?? PHONE_NUMBER_ID;
  const from = opts?.from ?? "54911531778707";
  const waMessageId =
    opts?.waMessageId ??
    "wamid.HBgNNTQ5MTE1MzE3Nzg3MDcVAgASGBQzQUNCNzY5RkE0NzE0QzE5RjQ0OQA=";

  if (opts?.withStatusesOnly) {
    return {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "1781693909700611",
          changes: [
            {
              value: {
                messaging_product: "whatsapp",
                metadata: {
                  display_phone_number: "5491136644656",
                  phone_number_id: phoneNumberId,
                },
                statuses: [
                  {
                    id: "wamid.outbound_status_1",
                    status: "delivered",
                    timestamp: "1726677922",
                    recipient_id: from,
                  },
                ],
              },
              field: "messages",
            },
          ],
        },
      ],
    };
  }

  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1781693909700611",
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "5491136644656",
                phone_number_id: phoneNumberId,
              },
              contacts: [{ profile: { name: "Gerardo Gallo" }, wa_id: from }],
              messages: [
                {
                  from,
                  id: waMessageId,
                  timestamp: "1726677922",
                  text: { body: opts?.text ?? "hola desde meta" },
                  type: "text",
                },
              ],
            },
            field: "messages",
          },
        ],
      },
    ],
  };
}

describe("WhatsApp webhook route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isDbConfigured.mockReturnValue(false);
    processWhatsAppInbound.mockResolvedValue({
      processed: 1,
      duplicates: 0,
      createdLeads: 0,
      createdContacts: 0,
      createdConversations: 0,
      statusesUpdated: 0,
    });
    resolveOrganizationForWhatsApp.mockResolvedValue({
      ok: true,
      organizationId: "org-onlinesalud",
      source: "env",
    });
  });

  it("GET returns challenge when token matches", async () => {
    const res = await GET(
      getReq({
        "hub.mode": "subscribe",
        "hub.verify_token": verifyToken,
        "hub.challenge": "challenge-xyz",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("challenge-xyz");
  });

  it("GET 403 on wrong token", async () => {
    const res = await GET(
      getReq({
        "hub.mode": "subscribe",
        "hub.verify_token": "wrong",
        "hub.challenge": "x",
      })
    );
    expect(res.status).toBe(403);
  });

  it("POST dry-run when DB not configured", async () => {
    const payload = realisticTextPayload();
    const res = await POST(postReq(JSON.stringify(payload)));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("dry-run");
    expect(json.count).toBe(1);
    expect(processWhatsAppInbound).not.toHaveBeenCalled();
  });

  it("POST rejects invalid JSON", async () => {
    const res = await POST(postReq("{not-json"));
    expect(res.status).toBe(400);
  });

  it("POST rejects invalid signature when header + secret present", async () => {
    const res = await POST(
      postReq("{}", { "x-hub-signature-256": "sha256=deadbeef" })
    );
    expect(res.status).toBe(401);
    expect(processWhatsAppInbound).not.toHaveBeenCalled();
  });

  it("POST accepts valid signature", async () => {
    const raw = JSON.stringify(realisticTextPayload());
    const sig = signMetaPayload(raw, appSecret);
    const res = await POST(postReq(raw, { "x-hub-signature-256": sig }));
    expect(res.status).toBe(200);
  });

  it("POST processes inbound text with production phone_number_id", async () => {
    isDbConfigured.mockReturnValue(true);
    const raw = JSON.stringify(realisticTextPayload());
    const res = await POST(postReq(raw));
    expect(res.status).toBe(200);
    expect(resolveOrganizationForWhatsApp).toHaveBeenCalledWith(
      expect.anything(),
      PHONE_NUMBER_ID
    );
    expect(processWhatsAppInbound).toHaveBeenCalledTimes(1);
    const [, orgId, inbound] = processWhatsAppInbound.mock.calls[0];
    expect(orgId).toBe("org-onlinesalud");
    expect(inbound).toHaveLength(1);
    expect(inbound[0].from).toBe("54911531778707");
    expect(inbound[0].text).toBe("hola desde meta");
    expect(inbound[0].phoneNumberId).toBe(PHONE_NUMBER_ID);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.processed).toBe(1);
  });

  it("POST skips unknown phone_number_id without calling processor", async () => {
    isDbConfigured.mockReturnValue(true);
    resolveOrganizationForWhatsApp.mockResolvedValue({
      ok: false,
      reason: "UNKNOWN_PHONE_NUMBER",
    });
    const raw = JSON.stringify(
      realisticTextPayload({ phoneNumberId: "999999999999999" })
    );
    const res = await POST(postReq(raw));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.skipped).toBe("UNKNOWN_PHONE_NUMBER");
    expect(processWhatsAppInbound).not.toHaveBeenCalled();
  });

  it("POST awaits processor (no deferred fire-and-forget ACK)", async () => {
    isDbConfigured.mockReturnValue(true);
    let finished = false;
    processWhatsAppInbound.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      finished = true;
      return {
        processed: 1,
        duplicates: 0,
        createdLeads: 0,
        createdContacts: 0,
        createdConversations: 0,
        statusesUpdated: 0,
      };
    });
    const res = await POST(postReq(JSON.stringify(realisticTextPayload())));
    expect(finished).toBe(true);
    expect(res.status).toBe(200);
  });

  it("POST returns 500 when processor throws so Meta can retry", async () => {
    isDbConfigured.mockReturnValue(true);
    processWhatsAppInbound.mockRejectedValue(new Error("db_down"));
    const res = await POST(postReq(JSON.stringify(realisticTextPayload())));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("process_failed");
  });

  it("POST status-only webhook still resolves org and processes", async () => {
    isDbConfigured.mockReturnValue(true);
    processWhatsAppInbound.mockResolvedValue({
      processed: 1,
      duplicates: 0,
      createdLeads: 0,
      createdContacts: 0,
      createdConversations: 0,
      statusesUpdated: 1,
    });
    const res = await POST(
      postReq(JSON.stringify(realisticTextPayload({ withStatusesOnly: true })))
    );
    expect(res.status).toBe(200);
    expect(processWhatsAppInbound).toHaveBeenCalled();
    const inbound = processWhatsAppInbound.mock.calls[0][2];
    expect(inbound[0].status).toBe("delivered");
  });

  it("POST accepts empty messages/statuses event", async () => {
    const res = await POST(
      postReq(JSON.stringify({ entry: [{ changes: [{ value: {} }] }] }))
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.count).toBe(0);
  });
});
