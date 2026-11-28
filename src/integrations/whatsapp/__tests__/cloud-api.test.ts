import { describe, expect, it, vi, afterEach } from "vitest";

import {
  extractWhatsAppPhoneNumberId,
  inboundBodyPlaceholder,
  parseCloudApiPayload,
  signMetaPayload,
  verifyMetaSignature,
} from "@/integrations/whatsapp/parse-cloud-payload";
import { LiveWhatsAppClient } from "@/integrations/whatsapp/live-client";
import { MockWhatsAppClient } from "@/integrations/whatsapp/mock-client";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";

const SAMPLE_SECRET = "test-app-secret-not-real";

function cloudTextPayload(opts?: {
  phoneNumberId?: string;
  messageId?: string;
  from?: string;
  text?: string;
  type?: string;
}) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: "5491136644656",
                phone_number_id: opts?.phoneNumberId ?? "1335795489616096",
              },
              contacts: [
                {
                  profile: { name: "Ana Test" },
                  wa_id: opts?.from ?? "5491199887766",
                },
              ],
              messages: [
                {
                  id: opts?.messageId ?? "wamid.TEST_TEXT_1",
                  from: opts?.from ?? "5491199887766",
                  timestamp: "1710000000",
                  type: opts?.type ?? "text",
                  text:
                    opts?.type && opts.type !== "text"
                      ? undefined
                      : { body: opts?.text ?? "Hola quiero tasar" },
                  image: opts?.type === "image" ? { id: "media_img_1" } : undefined,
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

function cloudStatusPayload(status: string, id = "wamid.OUT_1") {
  return {
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "1335795489616096" },
              statuses: [
                {
                  id,
                  status,
                  timestamp: "1710000100",
                  recipient_id: "5491199887766",
                  errors:
                    status === "failed"
                      ? [{ code: 131047, title: "Re-engagement", message: "msg" }]
                      : undefined,
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

describe("Meta signature (X-Hub-Signature-256)", () => {
  it("accepts valid signature over raw body", () => {
    const raw = JSON.stringify(cloudTextPayload());
    const sig = signMetaPayload(raw, SAMPLE_SECRET);
    expect(verifyMetaSignature(raw, sig, SAMPLE_SECRET)).toBe(true);
  });

  it("rejects invalid signature", () => {
    const raw = JSON.stringify(cloudTextPayload());
    expect(
      verifyMetaSignature(raw, "sha256=deadbeef", SAMPLE_SECRET)
    ).toBe(false);
  });

  it("rejects missing secret or header", () => {
    const raw = "{}";
    expect(verifyMetaSignature(raw, null, SAMPLE_SECRET)).toBe(false);
    expect(verifyMetaSignature(raw, "sha256=abc", undefined)).toBe(false);
  });

  it("rejects tampered body", () => {
    const raw = JSON.stringify(cloudTextPayload());
    const sig = signMetaPayload(raw, SAMPLE_SECRET);
    expect(verifyMetaSignature(raw + " ", sig, SAMPLE_SECRET)).toBe(false);
  });
});

describe("parseCloudApiPayload", () => {
  it("parses text inbound with profile and phone_number_id", () => {
    const events = parseCloudApiPayload(cloudTextPayload());
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("text");
    expect(events[0].text).toBe("Hola quiero tasar");
    expect(events[0].profileName).toBe("Ana Test");
    expect(events[0].phoneNumberId).toBe("1335795489616096");
  });

  it("maps non-text types without breaking", () => {
    const events = parseCloudApiPayload(
      cloudTextPayload({ type: "image", messageId: "wamid.IMG" })
    );
    expect(events[0].type).toBe("image");
    expect(events[0].mediaId).toBe("media_img_1");
    expect(inboundBodyPlaceholder("image")).toBe("[Imagen recibida]");
    expect(inboundBodyPlaceholder("audio")).toBe("[Audio recibido]");
    expect(inboundBodyPlaceholder("document")).toBe("[Documento recibido]");
  });

  it("parses status events including failed errors", () => {
    const events = parseCloudApiPayload(cloudStatusPayload("failed"));
    expect(events[0].status).toBe("failed");
    expect(events[0].statusErrors?.[0]?.code).toBe(131047);
  });

  it("returns empty for payload without messages/statuses", () => {
    expect(parseCloudApiPayload({ entry: [{ changes: [{ value: {} }] }] })).toEqual(
      []
    );
  });

  it("extracts phone_number_id", () => {
    expect(extractWhatsAppPhoneNumberId(cloudTextPayload())).toBe(
      "1335795489616096"
    );
    expect(extractWhatsAppPhoneNumberId({})).toBeNull();
  });
});

describe("Mock + Live clients", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("mock sendText and sendTemplate return provider ids", async () => {
    const client = new MockWhatsAppClient("verify-token");
    const text = await client.sendText({ to: "5491112345678", body: "hola" });
    expect(text.status).toBe("mocked");
    expect(text.messageId).toMatch(/^mock_/);

    const tpl = await client.sendTemplate({
      to: "5491112345678",
      name: "hello_world",
    });
    expect(tpl.status).toBe("mocked");
    expect(tpl.messageId).toMatch(/^mock_tpl_/);
  });

  it("mock can simulate send failure", async () => {
    const client = new MockWhatsAppClient("verify");
    client.failNextSend = true;
    const result = await client.sendText({ to: "54911", body: "x" });
    expect(result.status).toBe("failed");
    expect(result.errorCode).toBe("mock_fail");
  });

  it("GET verifyWebhook challenge", () => {
    const client = new MockWhatsAppClient("my-verify");
    expect(client.verifyWebhook("subscribe", "my-verify", "12345")).toBe("12345");
    expect(client.verifyWebhook("subscribe", "wrong", "12345")).toBeNull();
  });

  it("live sendText posts correct Graph payload and persists message id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: "wamid.LIVE_1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveWhatsAppClient(
      "1335795489616096",
      "token-not-real",
      "verify",
      SAMPLE_SECRET,
      "v21.0"
    );
    const result = await client.sendText({
      to: "5491199887766",
      body: "Hola CRM",
    });
    expect(result.status).toBe("sent");
    expect(result.messageId).toBe("wamid.LIVE_1");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://graph.facebook.com/v21.0/1335795489616096/messages"
    );
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "5491199887766",
      type: "text",
      text: { body: "Hola CRM" },
    });
  });

  it("live sendTemplate uses type template", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: "wamid.TPL_1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const client = new LiveWhatsAppClient(
      "pid",
      "tok",
      "v",
      SAMPLE_SECRET,
      "v22.0"
    );
    await client.sendTemplate({
      to: "54911",
      name: "hello_world",
      languageCode: "es_AR",
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.type).toBe("template");
    expect(body.template.name).toBe("hello_world");
    expect(fetchMock.mock.calls[0][0]).toContain("/v22.0/");
  });

  it("live maps Meta HTTP errors without exposing raw secrets", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 190, message: "Invalid OAuth access token" },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const client = new LiveWhatsAppClient("pid", "tok", "v", SAMPLE_SECRET);
    const result = await client.sendText({ to: "1", body: "x" });
    expect(result.status).toBe("failed");
    expect(result.errorCode).toBe("190");
    expect(result.errorMessage).toContain("Invalid OAuth");
  });

  it("live handles 429 and timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ error: { code: 4, message: "rate limit" } }),
      })
    );
    const client = new LiveWhatsAppClient("pid", "tok", "v", SAMPLE_SECRET);
    const r429 = await client.sendText({ to: "1", body: "x" });
    expect(r429.status).toBe("failed");
    expect(r429.errorCode).toBe("4");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        const err = new Error("aborted");
        err.name = "AbortError";
        return Promise.reject(err);
      })
    );
    const rTimeout = await client.sendText({ to: "1", body: "x" });
    expect(rTimeout.errorCode).toBe("timeout");
  });

  it("live verifySignature uses raw body HMAC", () => {
    const client = new LiveWhatsAppClient("pid", "tok", "v", SAMPLE_SECRET);
    const raw = '{"ok":true}';
    const sig = signMetaPayload(raw, SAMPLE_SECRET);
    expect(client.verifySignature(raw, sig)).toBe(true);
    expect(client.verifySignature(raw, "sha256=nope")).toBe(false);
  });
});

describe("24h window", () => {
  it("inbound timestamp opens the session window", () => {
    const now = new Date("2026-09-18T15:00:00.000Z");
    const recent = new Date("2026-09-18T10:00:00.000Z");
    expect(isWithinWhatsAppSession(recent, now)).toBe(true);
    expect(isWithinWhatsAppSession(null, now)).toBe(false);
    expect(
      isWithinWhatsAppSession(new Date("2026-09-16T15:00:00.000Z"), now)
    ).toBe(false);
  });
});
