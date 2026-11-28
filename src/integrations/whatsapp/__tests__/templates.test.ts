import { describe, expect, it, vi } from "vitest";

import {
  buildTemplateComponents,
  listTemplates,
  previewTemplate,
  resolveTemplate,
  templateByName,
} from "@/integrations/whatsapp/templates";
import { parseCloudApiPayload } from "@/integrations/whatsapp/parse-cloud-payload";
import { LiveWhatsAppClient } from "@/integrations/whatsapp/live-client";
import { isWithinWhatsAppSession } from "@/services/whatsapp-inbound";
import { normalizePhone } from "@/lib/phone";

describe("WhatsApp template catalog", () => {
  it("is disabled until approved by env and allows name overrides", () => {
    const env = {
      WHATSAPP_TPL_COTIZACION_APPROVED: "true",
      WHATSAPP_TPL_COTIZACION_NAME: "cotizacion_v2",
    };
    const all = listTemplates(env);
    expect(all.map((t) => t.key)).toEqual([
      "PRIMER_CONTACTO",
      "COTIZACION",
      "DOCUMENTACION",
      "SEGUIMIENTO",
    ]);
    expect(all.filter((t) => t.approved).map((t) => t.key)).toEqual(["COTIZACION"]);
    expect(resolveTemplate("COTIZACION", env).name).toBe("cotizacion_v2");
    expect(resolveTemplate("PRIMER_CONTACTO", {}).languageCode).toBe("es_AR");
    expect(templateByName("cotizacion_v2", env)?.key).toBe("COTIZACION");
  });

  it("builds named body parameters in the template order", () => {
    const components = buildTemplateComponents("COTIZACION", {
      nombre: "Ana",
      prepaga: "Medifé",
      plan: "Bronce",
      valor: "$ 90.000",
    });
    expect(components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", parameter_name: "nombre", text: "Ana" },
          { type: "text", parameter_name: "prepaga", text: "Medifé" },
          { type: "text", parameter_name: "plan", text: "Bronce" },
          { type: "text", parameter_name: "valor", text: "$ 90.000" },
        ],
      },
    ]);
  });

  it("falls back when a value is missing (Meta rejects empty params)", () => {
    const components = buildTemplateComponents("PRIMER_CONTACTO", { nombre: "  " });
    expect(
      (components[0] as { parameters: { text: string }[] }).parameters[0].text
    ).toBe("cliente");
  });

  it("preview includes the values", () => {
    const text = previewTemplate("DOCUMENTACION", { nombre: "Ana", prepaga: "Hominis" });
    expect(text).toContain("Ana");
    expect(text).toContain("Hominis");
  });
});

describe("24h session vs template outbound", () => {
  it("null last_customer_message_at means closed window", () => {
    expect(isWithinWhatsAppSession(null)).toBe(false);
  });

  it("recent inbound opens window; old inbound closes it", () => {
    const now = new Date("2026-09-20T18:00:00.000Z");
    expect(
      isWithinWhatsAppSession(new Date("2026-09-20T10:00:00.000Z"), now)
    ).toBe(true);
    expect(
      isWithinWhatsAppSession(new Date("2026-09-18T18:00:00.000Z"), now)
    ).toBe(false);
  });
});

describe("template phone normalization", () => {
  it("normalizes landing-style phones for Graph to=", () => {
    expect(normalizePhone("0111531778707")).toBe("5491131778707");
    expect(normalizePhone("11 3177-8707")).toBe("5491131778707");
  });
});

describe("LiveWhatsAppClient sendTemplate payload", () => {
  it("posts type=template with name, language, and body components", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: "wamid.TPL_CONFIRM" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new LiveWhatsAppClient(
      "1335795489616096",
      "token",
      "verify",
      "secret",
      "v26.0"
    );
    const components = buildTemplateComponents("PRIMER_CONTACTO", { nombre: "Gerardo" });
    const result = await client.sendTemplate({
      to: normalizePhone("0111531778707"),
      name: "os_primer_contacto",
      languageCode: "es_AR",
      components,
    });

    expect(result.status).toBe("sent");
    expect(result.messageId).toBe("wamid.TPL_CONFIRM");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.type).toBe("template");
    expect(body.to).toBe("5491131778707");
    expect(body.template.name).toBe("os_primer_contacto");
    expect(body.template.language.code).toBe("es_AR");
    expect(body.template.components).toEqual(components);

    vi.unstubAllGlobals();
  });

  it("maps Meta errors to failed without inventing message id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 132000, message: "Template param mismatch" },
        }),
      })
    );
    const client = new LiveWhatsAppClient("pid", "token", "v", "s", "v26.0");
    const result = await client.sendTemplate({
      to: "5491131778707",
      name: "os_primer_contacto",
      languageCode: "es_AR",
      components: buildTemplateComponents("PRIMER_CONTACTO", { nombre: "X" }),
    });
    expect(result.status).toBe("failed");
    expect(result.messageId).toBe("");
    expect(result.errorCode).toBe("132000");
    vi.unstubAllGlobals();
  });
});

describe("quick reply / button inbound parse", () => {
  it("parses template button reply as text body", () => {
    const events = parseCloudApiPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "1335795489616096" },
                messages: [
                  {
                    from: "5491131778707",
                    id: "wamid.btn1",
                    timestamp: "1726678000",
                    type: "button",
                    button: {
                      text: "Prefiero una llamada",
                      payload: "Prefiero una llamada",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("button");
    expect(events[0].text).toBe("Prefiero una llamada");
  });

  it("parses interactive button_reply title", () => {
    const events = parseCloudApiPayload({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "1335795489616096" },
                messages: [
                  {
                    from: "5491131778707",
                    id: "wamid.int1",
                    timestamp: "1726678001",
                    type: "interactive",
                    interactive: {
                      type: "button_reply",
                      button_reply: {
                        id: "call",
                        title: "Llamada Telefónica",
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0].type).toBe("interactive");
    expect(events[0].text).toBe("Llamada Telefónica");
  });

  it("still parses plain text inbound", () => {
    const events = parseCloudApiPayload({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "1335795489616096" },
                messages: [
                  {
                    from: "5491131778707",
                    id: "wamid.txt1",
                    timestamp: "1726678002",
                    type: "text",
                    text: { body: "hola" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events[0].text).toBe("hola");
    expect(events[0].type).toBe("text");
  });
});
