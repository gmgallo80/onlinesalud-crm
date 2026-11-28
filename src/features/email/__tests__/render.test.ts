import { describe, expect, it } from "vitest";
import { isValidEmailAddress, renderTemplate, textToHtml } from "../render";
import { sanitizeSmtpError, resolveEmailStatus } from "@/integrations/email";

describe("renderTemplate", () => {
  it("fills known variables and reports missing ones", () => {
    const r = renderTemplate("Hola {{nombre}}, {{ prepaga }} plan {{plan}}. {{otra}}", {
      nombre: "Ana",
      prepaga: "Medifé",
    });
    expect(r.text).toBe("Hola Ana, Medifé plan . {{otra}}");
    expect(r.missing).toEqual(["plan"]);
  });
});

describe("textToHtml", () => {
  it("escapes html and keeps paragraphs and links", () => {
    const html = textToHtml("Hola <b>x</b>\n\nVer https://a.com/x");
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain('<a href="https://a.com/x"');
    expect(html.match(/<p /g)).toHaveLength(2);
  });
});

describe("email helpers", () => {
  it("validates addresses", () => {
    expect(isValidEmailAddress("ana@mail.com")).toBe(true);
    expect(isValidEmailAddress("ana@mail")).toBe(false);
    expect(isValidEmailAddress(null)).toBe(false);
  });
  it("sanitizes SMTP errors", () => {
    expect(sanitizeSmtpError("535 5.7.8 Authentication failed for user x pass y")).toMatch(/usuario o la contraseña/);
    expect(sanitizeSmtpError("weird")).toBe("No se pudo enviar el email.");
  });
  it("resolves status from env", () => {
    expect(resolveEmailStatus({ EMAIL_MODE: "mock" })).toEqual({ status: "MOCK" });
    expect(resolveEmailStatus({ EMAIL_MODE: "smtp" })).toEqual({
      status: "MISCONFIGURED",
      missing: ["SMTP_HOST", "EMAIL_FROM"],
    });
    expect(resolveEmailStatus({ EMAIL_MODE: "smtp", SMTP_HOST: "h", EMAIL_FROM: "a@b.co" })).toEqual({
      status: "SMTP",
      host: "h",
      from: "a@b.co",
    });
  });
});
