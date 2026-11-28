import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  FORBIDDEN_NOTICE_MESSAGE,
  ForbiddenNotice,
  isForbiddenError,
} from "@/components/admin/forbidden-notice";

describe("isForbiddenError", () => {
  it("matches only error=forbidden", () => {
    expect(isForbiddenError("forbidden")).toBe(true);
    expect(isForbiddenError(["forbidden", "x"])).toBe(true);
    for (const v of [undefined, "", "Forbidden", "unauthorized", ["x", "forbidden"]]) {
      expect(isForbiddenError(v)).toBe(false);
    }
  });
});

describe("ForbiddenNotice", () => {
  it("announces the permission message as an alert", () => {
    const html = renderToStaticMarkup(createElement(ForbiddenNotice));
    expect(FORBIDDEN_NOTICE_MESSAGE).toBe("No tenés permisos para acceder a esta sección.");
    expect(html).toContain('role="alert"');
    expect(html).toContain("No tenés permisos para acceder a esta sección.");
    expect(html).toContain('href="/admin"');
  });

  it("dismisses to the given href", () => {
    const html = renderToStaticMarkup(
      createElement(ForbiddenNotice, { dismissHref: "/admin?period=30d" })
    );
    expect(html).toContain('href="/admin?period=30d"');
  });
});
