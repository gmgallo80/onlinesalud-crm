import { randomUUID } from "node:crypto";

import type {
  KbSeedCategoryRow,
  KbSeedDocumentRow,
  KbSeedPort,
  KbSeedTxPort,
  KbSeedVersionRow,
} from "@/features/assistant/kb-seed/port";
import {
  emptyKbSeedRegistry,
  type KbSeedRegistry,
} from "@/features/assistant/kb-seed/registry";

/**
 * In-memory KB seed port for unit tests (transactional rollback supported).
 */
export function createMemoryKbSeedPort(opts?: {
  orgs?: { id: string; slug: string }[];
}): KbSeedPort & {
  categories: KbSeedCategoryRow[];
  documents: KbSeedDocumentRow[];
  versions: KbSeedVersionRow[];
  registries: Map<string, KbSeedRegistry>;
  /** Mutate a document as if edited in UI (bumps version). */
  simulateManualEdit(
    documentId: string,
    patch: { title?: string; body?: string }
  ): void;
  simulateSetStatus(
    documentId: string,
    status: "DRAFT" | "ACTIVE" | "ARCHIVED"
  ): void;
} {
  const orgs = [...(opts?.orgs ?? [])];
  const categories: KbSeedCategoryRow[] = [];
  const documents: KbSeedDocumentRow[] = [];
  const versions: KbSeedVersionRow[] = [];
  const registries = new Map<string, KbSeedRegistry>();

  type Snap = {
    categories: KbSeedCategoryRow[];
    documents: KbSeedDocumentRow[];
    versions: KbSeedVersionRow[];
    registries: Map<string, KbSeedRegistry>;
  };

  function snapshot(): Snap {
    return {
      categories: structuredClone(categories),
      documents: structuredClone(documents),
      versions: structuredClone(versions),
      registries: new Map(
        [...registries.entries()].map(([k, v]) => [k, structuredClone(v)])
      ),
    };
  }

  function restore(s: Snap) {
    categories.splice(0, categories.length, ...s.categories);
    documents.splice(0, documents.length, ...s.documents);
    versions.splice(0, versions.length, ...s.versions);
    registries.clear();
    for (const [k, v] of s.registries) registries.set(k, v);
  }

  function makeTx(): KbSeedTxPort {
    return {
      async createCategory(input) {
        if (
          categories.some(
            (c) =>
              c.organizationId === input.organizationId &&
              c.slug === input.slug
          )
        ) {
          throw new Error(`Duplicate category slug ${input.slug}`);
        }
        const row: KbSeedCategoryRow = {
          id: randomUUID(),
          organizationId: input.organizationId,
          name: input.name,
          slug: input.slug,
        };
        categories.push(row);
        return row;
      },
      async createDocument(input) {
        const row: KbSeedDocumentRow = {
          id: randomUUID(),
          organizationId: input.organizationId,
          categoryId: input.categoryId,
          title: input.title,
          body: input.body,
          status: "DRAFT",
          version: 1,
        };
        documents.push(row);
        versions.push({
          documentId: row.id,
          organizationId: input.organizationId,
          version: 1,
          title: row.title,
          body: row.body,
          status: "DRAFT",
        });
        return row;
      },
      async listVersions(documentId) {
        return versions.filter((v) => v.documentId === documentId);
      },
      async saveRegistry(organizationId, registry) {
        registries.set(organizationId, structuredClone(registry));
      },
    };
  }

  const port: KbSeedPort & {
    categories: KbSeedCategoryRow[];
    documents: KbSeedDocumentRow[];
    versions: KbSeedVersionRow[];
    registries: Map<string, KbSeedRegistry>;
    simulateManualEdit: (
      documentId: string,
      patch: { title?: string; body?: string }
    ) => void;
    simulateSetStatus: (
      documentId: string,
      status: "DRAFT" | "ACTIVE" | "ARCHIVED"
    ) => void;
  } = {
    categories,
    documents,
    versions,
    registries,
    async findOrgBySlug(slug) {
      return orgs.find((o) => o.slug === slug) ?? null;
    },
    async listCategories(organizationId) {
      return categories.filter((c) => c.organizationId === organizationId);
    },
    async listDocuments(organizationId) {
      return documents.filter((d) => d.organizationId === organizationId);
    },
    async loadRegistry(organizationId) {
      return structuredClone(
        registries.get(organizationId) ?? emptyKbSeedRegistry()
      );
    },
    async runInTransaction(fn) {
      const before = snapshot();
      try {
        return await fn(makeTx());
      } catch (e) {
        restore(before);
        throw e;
      }
    },
    simulateManualEdit(documentId, patch) {
      const doc = documents.find((d) => d.id === documentId);
      if (!doc) throw new Error("doc missing");
      doc.title = patch.title ?? doc.title;
      doc.body = patch.body ?? doc.body;
      doc.version += 1;
      versions.push({
        documentId: doc.id,
        organizationId: doc.organizationId,
        version: doc.version,
        title: doc.title,
        body: doc.body,
        status: doc.status,
      });
    },
    simulateSetStatus(documentId, status) {
      const doc = documents.find((d) => d.id === documentId);
      if (!doc) throw new Error("doc missing");
      doc.status = status;
      doc.version += 1;
      versions.push({
        documentId: doc.id,
        organizationId: doc.organizationId,
        version: doc.version,
        title: doc.title,
        body: doc.body,
        status: doc.status,
      });
    },
  };

  return port;
}
