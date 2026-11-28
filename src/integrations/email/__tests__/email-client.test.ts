import { describe, expect, it } from "vitest";

import { MisconfiguredEmailClient, MockEmailClient, resolveEmailStatus, sanitizeSmtpError } from "../index";

describe("email client selection", () => {
  it("mock unless EMAIL_MODE=smtp", () => {
    expect(resolveEmailStatus({ EMAIL_MODE: "mock" })).toEqual({ status: "MOCK" });
    expect(resolveEmailStatus({})).toEqual({ status: "MOCK" });
  });

  it("smtp needs host and from; password when a user is set", () => {
    expect(resolveEmailStatus({ EMAIL_MODE: "smtp" })).toMatchObject({ status: "MISCONFIGURED", missing: ["SMTP_HOST", "EMAIL_FROM"] });
    expect(resolveEmailStatus({ EMAIL_MODE: "smtp", SMTP_HOST: "smtp.x", EMAIL_FROM: "a@b.c", SMTP_USER: "u" })).toMatchObject({
      status: "MISCONFIGURED",
      missing: ["SMTP_PASSWORD"],
    });
    expect(resolveEmailStatus({ EMAIL_MODE: "smtp", SMTP_HOST: "smtp.x", EMAIL_FROM: "a@b.c" })).toMatchObject({ status: "SMTP" });
  });

  it("an incomplete SMTP setup fails visibly instead of pretending to send", async () => {
    const r = await new MisconfiguredEmailClient(["SMTP_HOST"]).send();
    expect(r).toEqual({ status: "failed", error: "SMTP incompleto: falta SMTP_HOST" });
    expect((await new MockEmailClient().send({ to: "a@b.c", subject: "s", text: "t" })).status).toBe("mock");
  });

  it("never leaks credentials in SMTP errors", () => {
    const msg = sanitizeSmtpError("Invalid login: 535 user=ventas@onlinesalud.com.ar pass=Secreto123");
    expect(msg).not.toContain("Secreto123");
  });
});
