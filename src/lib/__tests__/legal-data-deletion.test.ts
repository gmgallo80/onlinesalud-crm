import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { isPublicPath } from "@/lib/auth/route-gates";

const srcRoot = join(process.cwd(), "src");

function readSrc(relativePath: string): string {
  return readFileSync(join(srcRoot, relativePath), "utf8");
}

describe("legal data deletion page", () => {
  it("is a public path under /legal/", () => {
    expect(isPublicPath("/legal/data-deletion")).toBe(true);
    expect(isPublicPath("/legal/privacy")).toBe(true);
  });

  it("exists with title, deletion instructions, and privacy link", () => {
    const page = readSrc("app/legal/data-deletion/page.tsx");
    expect(page).toContain("Eliminación de datos personales");
    expect(page).toContain("Solicitud de eliminación de datos");
    expect(page).toContain("LegalContact");
    expect(page).toContain('href="/legal/privacy"');
    expect(page).toContain("eliminar o");
    expect(page).toContain("anonimizar");
  });

  it("is the only area crawlers may visit", () => {
    const robots = readSrc("app/robots.ts");
    expect(robots).toContain('allow: "/legal/"');
    expect(robots).toContain('disallow: "/"');
  });
});
