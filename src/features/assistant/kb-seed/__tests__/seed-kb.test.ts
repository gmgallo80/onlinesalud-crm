import { describe, expect, it } from "vitest";

import { hashKbSeedContent } from "@/features/assistant/kb-seed/content-hash";
import {
  KB_BASE_CATEGORIES,
  KB_BASE_DOCUMENTS,
  KB_ORG_SLUG,
} from "@/features/assistant/kb-seed/manifest";
import { createMemoryKbSeedPort } from "@/features/assistant/kb-seed/memory-port";
import {
  formatKbSeedReport,
  planDocument,
  seedKnowledgeBase,
} from "@/features/assistant/kb-seed/seed-kb";
import {
  emptyKbSeedRegistry,
  parseKbSeedRegistry,
} from "@/features/assistant/kb-seed/registry";

const ORG_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_ORG_ID = "22222222-2222-2222-2222-222222222222";

function portWithOrg() {
  return createMemoryKbSeedPort({
    orgs: [
      { id: ORG_ID, slug: KB_ORG_SLUG },
      { id: OTHER_ORG_ID, slug: "other-org" },
    ],
  });
}

describe("Opciones de Salud KB seed manifest", () => {
  it("defines 8 categories and 5 documents with unique seedKeys", () => {
    expect(KB_BASE_CATEGORIES).toHaveLength(8);
    expect(KB_BASE_DOCUMENTS).toHaveLength(5);
    const keys = KB_BASE_DOCUMENTS.map((d) => d.seedKey);
    expect(new Set(keys).size).toBe(5);
    const slugs = KB_BASE_CATEGORIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(8);
  });
});

describe("kb seed content hash", () => {
  it("is stable for identical title/body", () => {
    expect(hashKbSeedContent("A", "B")).toBe(hashKbSeedContent("A", "B"));
    expect(hashKbSeedContent("A", "B")).not.toBe(hashKbSeedContent("A", "C"));
  });
});

describe("kb seed registry parse", () => {
  it("returns empty registry for null", () => {
    expect(parseKbSeedRegistry(null).documents).toEqual({});
  });
});

describe("seedKnowledgeBase", () => {
  it("fails safely when organization slug is missing", async () => {
    const port = createMemoryKbSeedPort({ orgs: [] });
    const report = await seedKnowledgeBase(port, { execute: true });
    expect(report.error).toMatch(/not found/i);
    expect(report.databaseModified).toBe(false);
    expect(port.documents).toHaveLength(0);
  });

  it("dry-run does not write", async () => {
    const port = portWithOrg();
    const report = await seedKnowledgeBase(port, { execute: false });
    expect(report.execute).toBe(false);
    expect(report.databaseModified).toBe(false);
    expect(report.categories.create).toBe(8);
    expect(report.documents.create).toBe(5);
    expect(port.categories).toHaveLength(0);
    expect(port.documents).toHaveLength(0);
    expect(port.registries.size).toBe(0);

    const text = formatKbSeedReport(report);
    expect(text).toContain("Organization: onlinesalud");
    expect(text).toContain("CREATE: 8");
    expect(text).toContain("CREATE: 5");
    expect(text).toContain("Database modified: NO");
  });

  it("execute creates 8 categories and 5 DRAFT documents with version 1", async () => {
    const port = portWithOrg();
    const report = await seedKnowledgeBase(port, { execute: true });
    expect(report.error).toBeUndefined();
    expect(report.databaseModified).toBe(true);
    expect(report.categories.create).toBe(8);
    expect(report.documents.create).toBe(5);
    expect(port.categories).toHaveLength(8);
    expect(port.documents).toHaveLength(5);
    expect(port.documents.every((d) => d.status === "DRAFT")).toBe(true);
    expect(port.documents.every((d) => d.version === 1)).toBe(true);
    expect(port.documents.every((d) => d.organizationId === ORG_ID)).toBe(true);
    for (const doc of port.documents) {
      const vers = port.versions.filter((v) => v.documentId === doc.id);
      expect(vers.some((v) => v.version === 1)).toBe(true);
    }
    const registry = port.registries.get(ORG_ID);
    expect(registry).toBeTruthy();
    expect(Object.keys(registry!.documents)).toHaveLength(5);
  });

  it("second execute is idempotent (no duplicates)", async () => {
    const port = portWithOrg();
    await seedKnowledgeBase(port, { execute: true });
    const midCats = port.categories.length;
    const midDocs = port.documents.length;

    const second = await seedKnowledgeBase(port, { execute: true });
    expect(second.categories.create).toBe(0);
    expect(second.categories.existing).toBe(8);
    expect(second.documents.create).toBe(0);
    expect(second.documents.unchanged).toBe(5);
    expect(second.documents.conflict).toBe(0);
    expect(second.databaseModified).toBe(false);
    expect(port.categories).toHaveLength(midCats);
    expect(port.documents).toHaveLength(midDocs);

    const dry = await seedKnowledgeBase(port, { execute: false });
    expect(dry.categories.create).toBe(0);
    expect(dry.categories.existing).toBe(8);
    expect(dry.documents.create).toBe(0);
    expect(dry.documents.unchanged).toBe(5);
    expect(dry.documents.conflict).toBe(0);
    expect(dry.databaseModified).toBe(false);
  });

  it("manual edit produces CONFLICT and does not overwrite", async () => {
    const port = portWithOrg();
    await seedKnowledgeBase(port, { execute: true });
    const target = port.documents[0]!;
    const originalBody = target.body;
    port.simulateManualEdit(target.id, { body: originalBody + "\n\nEDITADO" });

    const report = await seedKnowledgeBase(port, { execute: true });
    expect(report.documents.conflict).toBeGreaterThanOrEqual(1);
    const conflict = report.documents.items.find(
      (i) => i.action === "CONFLICT" && i.documentId === target.id
    );
    expect(conflict).toMatchObject({
      action: "CONFLICT",
      reason: "MANUALLY_MODIFIED",
    });
    const after = port.documents.find((d) => d.id === target.id)!;
    expect(after.body).toBe(originalBody + "\n\nEDITADO");
    expect(after.body).not.toBe(originalBody);
  });

  it("ACTIVE document is never overwritten", async () => {
    const port = portWithOrg();
    await seedKnowledgeBase(port, { execute: true });
    const target = port.documents[1]!;
    const bodyBefore = target.body;
    port.simulateSetStatus(target.id, "ACTIVE");

    const report = await seedKnowledgeBase(port, { execute: true });
    const conflict = report.documents.items.find(
      (i) => i.action === "CONFLICT" && i.documentId === target.id
    );
    expect(conflict).toMatchObject({ action: "CONFLICT", reason: "ACTIVE" });
    expect(port.documents.find((d) => d.id === target.id)!.body).toBe(
      bodyBefore
    );
    expect(port.documents.find((d) => d.id === target.id)!.status).toBe(
      "ACTIVE"
    );
  });

  it("isolates by organization", async () => {
    const port = portWithOrg();
    await seedKnowledgeBase(port, { execute: true });
    expect(port.documents.every((d) => d.organizationId === ORG_ID)).toBe(true);
    expect(port.categories.every((c) => c.organizationId === ORG_ID)).toBe(
      true
    );

    const other = await seedKnowledgeBase(port, {
      execute: true,
      orgSlug: "other-org",
    });
    expect(other.organizationId).toBe(OTHER_ORG_ID);
    expect(other.documents.create).toBe(5);
    expect(
      port.documents.filter((d) => d.organizationId === OTHER_ORG_ID)
    ).toHaveLength(5);
    expect(
      port.documents.filter((d) => d.organizationId === ORG_ID)
    ).toHaveLength(5);
  });

  it("rolls back on intermediate error (no inconsistent import)", async () => {
    const port = portWithOrg();
    await expect(
      seedKnowledgeBase(port, {
        execute: true,
        failAfterDocumentCreates: 3,
      })
    ).rejects.toThrow(/Injected failure/);

    expect(port.categories).toHaveLength(0);
    expect(port.documents).toHaveLength(0);
    expect(port.versions).toHaveLength(0);
    expect(port.registries.size).toBe(0);
  });

  it("title collision without registry is CONFLICT", () => {
    const def = KB_BASE_DOCUMENTS[0]!;
    const item = planDocument({
      def,
      registry: emptyKbSeedRegistry(),
      docsById: new Map(),
      docsByTitle: new Map([
        [def.title, { id: "x", title: def.title, status: "DRAFT" }],
      ]),
      organizationId: ORG_ID,
    });
    expect(item).toMatchObject({
      action: "CONFLICT",
      reason: "TITLE_COLLISION",
    });
  });
});
