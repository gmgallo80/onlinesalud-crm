/**
 * Knowledge document update/versioning + org isolation (requires DATABASE_URL).
 */
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db, isDbConfigured } from "@/db";
import {
  knowledgeCategories,
  knowledgeDocuments,
  knowledgeDocumentVersions,
  organizations,
} from "@/db/schema";
import { LexicalKnowledgeRetriever } from "@/features/assistant/knowledge-retriever";
import {
  createKnowledgeCategory,
  createKnowledgeDocument,
  getKnowledgeDocument,
  listKnowledgeDocumentVersions,
  updateKnowledgeDocument,
} from "@/features/assistant/settings-store";

const run = isDbConfigured();

describe.runIf(run)("knowledge document admin integration", () => {
  const suffix = nanoid(8);
  let orgId = "";
  let otherOrgId = "";
  let categoryId = "";
  let documentId = "";

  it("creates DRAFT document with version 1", async () => {
    const [org] = await db
      .insert(organizations)
      .values({
        name: `KB Test ${suffix}`,
        slug: `kb-test-${suffix}`,
        timezone: "America/Argentina/Buenos_Aires",
        isDemo: true,
      })
      .returning();
    orgId = org!.id;

    const [other] = await db
      .insert(organizations)
      .values({
        name: `KB Other ${suffix}`,
        slug: `kb-other-${suffix}`,
        timezone: "America/Argentina/Buenos_Aires",
        isDemo: true,
      })
      .returning();
    otherOrgId = other!.id;

    const cat = await createKnowledgeCategory(db, {
      organizationId: orgId,
      name: "Institucional",
      slug: `institutional-${suffix}`,
    });
    categoryId = cat!.id;

    const doc = await createKnowledgeDocument(db, {
      organizationId: orgId,
      categoryId,
      title: `Doc ${suffix}`,
      body: "Contenido inicial autorizado",
      status: "DRAFT",
    });
    documentId = doc!.id;
    expect(doc!.status).toBe("DRAFT");
    expect(doc!.version).toBe(1);

    const versions = await listKnowledgeDocumentVersions(db, orgId, documentId);
    expect(versions.some((v) => v.version === 1)).toBe(true);
  });

  it("rejects empty title/content and invalid category from other org", async () => {
    await expect(
      createKnowledgeDocument(db, {
        organizationId: orgId,
        title: " ",
        body: "x",
      })
    ).rejects.toThrow(/título/i);

    const result = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      categoryId: "00000000-0000-0000-0000-000000000099",
      expectedVersion: 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_CATEGORY");
  });

  it("edits DRAFT and bumps version", async () => {
    const result = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      body: "Contenido editado",
      expectedVersion: 1,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.version).toBe(2);
      expect(result.document.body).toBe("Contenido editado");
      expect(result.document.status).toBe("DRAFT");
    }
    const versions = await listKnowledgeDocumentVersions(db, orgId, documentId);
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  it("optimistic concurrency blocks stale saves", async () => {
    const stale = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      body: "stale",
      expectedVersion: 1,
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toBe("VERSION_CONFLICT");

    const current = await getKnowledgeDocument(db, orgId, documentId);
    expect(current?.body).toBe("Contenido editado");
  });

  it("activate DRAFT → ACTIVE visible to retriever; DRAFT/ARCHIVED not", async () => {
    const activated = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      status: "ACTIVE",
      expectedVersion: 2,
    });
    expect(activated.ok).toBe(true);

    const doc = await getKnowledgeDocument(db, orgId, documentId);
    const retriever = new LexicalKnowledgeRetriever([
      {
        id: doc!.id,
        organizationId: doc!.organizationId,
        categoryId: doc!.categoryId,
        title: doc!.title,
        body: doc!.body,
        status: doc!.status,
      },
    ]);
    const hitsActive = await retriever.search({
      organizationId: orgId,
      query: "contenido",
    });
    expect(hitsActive).toHaveLength(1);

    const toDraft = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      status: "DRAFT",
      expectedVersion: 3,
    });
    expect(toDraft.ok).toBe(true);
    const draftDoc = await getKnowledgeDocument(db, orgId, documentId);
    const retrieverDraft = new LexicalKnowledgeRetriever([
      {
        id: draftDoc!.id,
        organizationId: draftDoc!.organizationId,
        categoryId: draftDoc!.categoryId,
        title: draftDoc!.title,
        body: draftDoc!.body,
        status: draftDoc!.status,
      },
    ]);
    expect(
      await retrieverDraft.search({ organizationId: orgId, query: "contenido" })
    ).toHaveLength(0);

    // back to ACTIVE then ARCHIVED
    await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      status: "ACTIVE",
      expectedVersion: 4,
    });
    const archived = await updateKnowledgeDocument(db, {
      organizationId: orgId,
      documentId,
      status: "ARCHIVED",
      expectedVersion: 5,
    });
    expect(archived.ok).toBe(true);
    const archDoc = await getKnowledgeDocument(db, orgId, documentId);
    const retrieverArch = new LexicalKnowledgeRetriever([
      {
        id: archDoc!.id,
        organizationId: archDoc!.organizationId,
        categoryId: archDoc!.categoryId,
        title: archDoc!.title,
        body: archDoc!.body,
        status: archDoc!.status,
      },
    ]);
    expect(
      await retrieverArch.search({ organizationId: orgId, query: "contenido" })
    ).toHaveLength(0);
  });

  it("organization isolation: other org cannot read/update", async () => {
    const missing = await getKnowledgeDocument(db, otherOrgId, documentId);
    expect(missing).toBeNull();

    const versions = await listKnowledgeDocumentVersions(
      db,
      otherOrgId,
      documentId
    );
    expect(versions).toHaveLength(0);

    const update = await updateKnowledgeDocument(db, {
      organizationId: otherOrgId,
      documentId,
      title: "hack",
      expectedVersion: 1,
    });
    expect(update.ok).toBe(false);
    if (!update.ok) expect(update.error).toBe("NOT_FOUND");
  });

  afterAll(async () => {
    if (!orgId) return;
    // Cascade via org delete
    await db.delete(organizations).where(eq(organizations.id, orgId));
    if (otherOrgId) {
      await db.delete(organizations).where(eq(organizations.id, otherOrgId));
    }
    // silence unused if cascade already removed
    void knowledgeCategories;
    void knowledgeDocuments;
    void knowledgeDocumentVersions;
  });
});
