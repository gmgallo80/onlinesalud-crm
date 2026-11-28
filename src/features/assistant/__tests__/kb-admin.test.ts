import { describe, expect, it } from "vitest";

import {
  canTransitionKbStatus,
  indexSeedRegistryByDocumentId,
  normalizeKbCategorySlug,
  summarizeKbDocuments,
  validateKbDocumentInput,
} from "@/features/assistant/kb-admin";
import { LexicalKnowledgeRetriever } from "@/features/assistant/knowledge-retriever";
import { hashKbSeedContent } from "@/features/assistant/kb-seed/content-hash";
import { planDocument } from "@/features/assistant/kb-seed/seed-kb";
import { emptyKbSeedRegistry } from "@/features/assistant/kb-seed/registry";
import { canManageAssistant } from "@/lib/auth/policies";

const ORG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("kb-admin helpers", () => {
  it("summarizes document counts", () => {
    expect(
      summarizeKbDocuments([
        { status: "DRAFT" },
        { status: "DRAFT" },
        { status: "ACTIVE" },
        { status: "ARCHIVED" },
      ])
    ).toEqual({ total: 4, draft: 2, active: 1, archived: 1 });
  });

  it("validates empty title/content", () => {
    expect(validateKbDocumentInput({ title: " ", body: "x" }).ok).toBe(false);
    expect(validateKbDocumentInput({ title: "T", body: "  " }).ok).toBe(false);
    expect(validateKbDocumentInput({ title: "T", body: "Body" }).ok).toBe(true);
  });

  it("normalizes category slug", () => {
    expect(normalizeKbCategorySlug("  Institucional Áreas ")).toBe(
      "institucional-areas"
    );
  });

  it("allows only documented status transitions", () => {
    expect(canTransitionKbStatus("DRAFT", "ACTIVE")).toBe(true);
    expect(canTransitionKbStatus("DRAFT", "ARCHIVED")).toBe(true);
    expect(canTransitionKbStatus("ACTIVE", "DRAFT")).toBe(true);
    expect(canTransitionKbStatus("ACTIVE", "ARCHIVED")).toBe(true);
    expect(canTransitionKbStatus("ARCHIVED", "DRAFT")).toBe(true);
    expect(canTransitionKbStatus("ARCHIVED", "ACTIVE")).toBe(false);
  });

  it("indexes seed registry by document id", () => {
    const map = indexSeedRegistryByDocumentId({
      "assistant-policies.alcance": {
        documentId: "doc-1",
        contentHash: "abc",
        versionAtSeed: 1,
      },
    });
    expect(map.get("doc-1")?.seedKey).toBe(
      "assistant-policies.alcance"
    );
  });
});

describe("KB RBAC", () => {
  it("ADMIN and MANAGER can manage assistant; AGENT cannot", () => {
    expect(canManageAssistant("ADMIN")).toBe(true);
    expect(canManageAssistant("MANAGER")).toBe(true);
    expect(canManageAssistant("AGENT")).toBe(false);
  });
});

describe("LexicalKnowledgeRetriever status + org isolation", () => {
  const docs = [
    {
      id: "1",
      organizationId: ORG_A,
      categoryId: null,
      title: "Activo A",
      body: "aportes prepaga plan",
      status: "ACTIVE" as const,
    },
    {
      id: "2",
      organizationId: ORG_A,
      categoryId: null,
      title: "Borrador A",
      body: "aportes prepaga plan",
      status: "DRAFT" as const,
    },
    {
      id: "3",
      organizationId: ORG_A,
      categoryId: null,
      title: "Archivado A",
      body: "aportes prepaga plan",
      status: "ARCHIVED" as const,
    },
    {
      id: "4",
      organizationId: ORG_B,
      categoryId: null,
      title: "Activo B",
      body: "aportes prepaga plan",
      status: "ACTIVE" as const,
    },
  ];

  it("returns only ACTIVE for the requested organization", async () => {
    const retriever = new LexicalKnowledgeRetriever(docs);
    const hits = await retriever.search({
      organizationId: ORG_A,
      query: "aportes plan",
    });
    expect(hits.map((h) => h.documentId)).toEqual(["1"]);
  });

  it("never returns DRAFT or ARCHIVED", async () => {
    const retriever = new LexicalKnowledgeRetriever(docs);
    const hits = await retriever.search({
      organizationId: ORG_A,
      query: "aportes",
    });
    expect(hits.every((h) => h.documentId === "1")).toBe(true);
  });
});

describe("seed manual-edit detection remains intact after UI edits", () => {
  it("planDocument reports MANUALLY_MODIFIED when version/hash diverge", () => {
    const seedKey = "assistant-policies.alcance";
    const title = "Política del asistente: alcance";
    const body = "contenido original";
    const hash = hashKbSeedContent(title, body);
    const documentId = "doc-seed-1";
    const registry = emptyKbSeedRegistry();
    registry.documents[seedKey] = {
      documentId,
      contentHash: hash,
      versionAtSeed: 1,
      categorySlug: "institutional",
      title,
    };

    const edited = planDocument({
      def: {
        seedKey,
        title,
        categorySlug: "institutional",
        body,
      },
      registry,
      docsById: new Map([
        [
          documentId,
          {
            id: documentId,
            organizationId: ORG_A,
            title,
            body: body + "\neditado",
            status: "DRAFT",
            version: 2,
          },
        ],
      ]),
      docsByTitle: new Map(),
      organizationId: ORG_A,
    });

    expect(edited).toMatchObject({
      action: "CONFLICT",
      reason: "MANUALLY_MODIFIED",
    });
  });
});
