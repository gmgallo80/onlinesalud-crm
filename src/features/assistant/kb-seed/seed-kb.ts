import { hashKbSeedContent } from "@/features/assistant/kb-seed/content-hash";
import {
  KB_BASE_CATEGORIES,
  KB_BASE_DOCUMENTS,
  KB_ORG_SLUG,
  KB_SEED_MANIFEST_VERSION,
  KB_SEED_SOURCE,
  type KbCategoryDef,
  type KbDocumentDef,
} from "@/features/assistant/kb-seed/manifest";
import { createDrizzleKbSeedPort } from "@/features/assistant/kb-seed/drizzle-port";
import type { KbSeedPort } from "@/features/assistant/kb-seed/port";
import {
  emptyKbSeedRegistry,
  type KbSeedRegistry,
} from "@/features/assistant/kb-seed/registry";
import type { DbClient } from "@/db";

export type { KbSeedRegistry, KbSeedRegistryEntry } from "@/features/assistant/kb-seed/registry";
export { parseKbSeedRegistry, emptyKbSeedRegistry } from "@/features/assistant/kb-seed/registry";

export type KbSeedConflictReason =
  | "MANUALLY_MODIFIED"
  | "ACTIVE"
  | "TITLE_COLLISION"
  | "MISSING_DOCUMENT"
  | "WRONG_ORG";

export type CategoryPlanItem =
  | { action: "CREATE"; slug: string; name: string }
  | { action: "EXISTING"; slug: string; name: string; categoryId: string };

export type DocumentPlanItem =
  | {
      action: "CREATE";
      seedKey: string;
      title: string;
      categorySlug: string;
      body: string;
      contentHash: string;
    }
  | {
      action: "UNCHANGED";
      seedKey: string;
      title: string;
      documentId: string;
    }
  | {
      action: "CONFLICT";
      seedKey: string;
      title: string;
      reason: KbSeedConflictReason;
      detail: string;
      documentId?: string;
    };

export type KbSeedReport = {
  organizationSlug: string;
  organizationId: string | null;
  execute: boolean;
  databaseModified: boolean;
  categories: {
    create: number;
    existing: number;
    items: CategoryPlanItem[];
  };
  documents: {
    create: number;
    unchanged: number;
    conflict: number;
    items: DocumentPlanItem[];
  };
  error?: string;
};

export type SeedKbOptions = {
  execute?: boolean;
  orgSlug?: string;
  categories?: readonly KbCategoryDef[];
  documents?: readonly KbDocumentDef[];
  /** Injected for tests — throws after N successful document creates. */
  failAfterDocumentCreates?: number;
  /** Override storage (memory port in unit tests). */
  port?: KbSeedPort;
};

export function planCategory(
  def: KbCategoryDef,
  existingBySlug: Map<string, { id: string; name: string; slug: string }>
): CategoryPlanItem {
  const hit = existingBySlug.get(def.slug);
  if (hit) {
    return {
      action: "EXISTING",
      slug: def.slug,
      name: hit.name,
      categoryId: hit.id,
    };
  }
  return { action: "CREATE", slug: def.slug, name: def.name };
}

export function planDocument(params: {
  def: KbDocumentDef;
  registry: KbSeedRegistry;
  docsById: Map<
    string,
    {
      id: string;
      organizationId: string;
      title: string;
      body: string;
      status: "DRAFT" | "ACTIVE" | "ARCHIVED";
      version: number;
    }
  >;
  docsByTitle: Map<string, { id: string; title: string; status: string }>;
  organizationId: string;
}): DocumentPlanItem {
  const { def, registry, docsById, docsByTitle, organizationId } = params;
  const contentHash = hashKbSeedContent(def.title, def.body);
  const entry = registry.documents[def.seedKey];

  if (entry) {
    const doc = docsById.get(entry.documentId);
    if (!doc) {
      return {
        action: "CONFLICT",
        seedKey: def.seedKey,
        title: def.title,
        reason: "MISSING_DOCUMENT",
        detail: `Registry points to missing documentId=${entry.documentId}`,
        documentId: entry.documentId,
      };
    }
    if (doc.organizationId !== organizationId) {
      return {
        action: "CONFLICT",
        seedKey: def.seedKey,
        title: def.title,
        reason: "WRONG_ORG",
        detail: "Registered document belongs to another organization",
        documentId: doc.id,
      };
    }
    if (doc.status === "ACTIVE") {
      return {
        action: "CONFLICT",
        seedKey: def.seedKey,
        title: def.title,
        reason: "ACTIVE",
        detail: "ACTIVE documents are never overwritten by the seed",
        documentId: doc.id,
      };
    }
    const currentHash = hashKbSeedContent(doc.title, doc.body);
    const manuallyModified =
      currentHash !== entry.contentHash || doc.version !== entry.versionAtSeed;
    if (manuallyModified) {
      return {
        action: "CONFLICT",
        seedKey: def.seedKey,
        title: def.title,
        reason: "MANUALLY_MODIFIED",
        detail:
          "Document was edited after import (version or content differs from seed registry). Not overwriting.",
        documentId: doc.id,
      };
    }
    if (currentHash !== contentHash) {
      return {
        action: "CONFLICT",
        seedKey: def.seedKey,
        title: def.title,
        reason: "MANUALLY_MODIFIED",
        detail:
          "Seed manifest content differs from registered document; refusing silent update.",
        documentId: doc.id,
      };
    }
    return {
      action: "UNCHANGED",
      seedKey: def.seedKey,
      title: def.title,
      documentId: doc.id,
    };
  }

  const titleHit = docsByTitle.get(def.title);
  if (titleHit) {
    return {
      action: "CONFLICT",
      seedKey: def.seedKey,
      title: def.title,
      reason: "TITLE_COLLISION",
      detail: `A document with the same title already exists (id=${titleHit.id}, status=${titleHit.status}) and is not in the seed registry. Not overwriting.`,
      documentId: titleHit.id,
    };
  }

  return {
    action: "CREATE",
    seedKey: def.seedKey,
    title: def.title,
    categorySlug: def.categorySlug,
    body: def.body,
    contentHash,
  };
}

export function formatKbSeedReport(report: KbSeedReport): string {
  const lines: string[] = [];
  lines.push(`Organization: ${report.organizationSlug}`);
  if (report.error) {
    lines.push(`ERROR: ${report.error}`);
  }
  if (report.organizationId) {
    lines.push(`Organization ID: ${report.organizationId}`);
  }
  lines.push("");
  lines.push("Categories:");
  lines.push(`CREATE: ${report.categories.create}`);
  lines.push(`EXISTING: ${report.categories.existing}`);
  lines.push("");
  lines.push("Documents:");
  lines.push(`CREATE: ${report.documents.create}`);
  lines.push(`UNCHANGED: ${report.documents.unchanged}`);
  lines.push(`CONFLICT: ${report.documents.conflict}`);
  if (report.documents.conflict > 0) {
    for (const item of report.documents.items) {
      if (item.action === "CONFLICT") {
        lines.push(`  - [${item.reason}] ${item.seedKey}: ${item.detail}`);
      }
    }
  }
  lines.push("");
  lines.push(
    `Database modified: ${report.databaseModified ? "YES" : "NO"}`
  );
  lines.push(`Mode: ${report.execute ? "EXECUTE" : "DRY RUN"}`);
  return lines.join("\n");
}

/**
 * Idempotent knowledge base importer.
 * Dry-run by default (`execute: false`). Never sets documents to ACTIVE.
 * Never changes AI_MODE.
 */
export async function seedKnowledgeBase(
  dbOrPort: DbClient | KbSeedPort,
  options: SeedKbOptions = {}
): Promise<KbSeedReport> {
  const execute = Boolean(options.execute);
  const orgSlug = options.orgSlug ?? KB_ORG_SLUG;
  const categoryDefs = options.categories ?? KB_BASE_CATEGORIES;
  const documentDefs = options.documents ?? KB_BASE_DOCUMENTS;

  const port: KbSeedPort =
    options.port ??
    ("findOrgBySlug" in dbOrPort
      ? (dbOrPort as KbSeedPort)
      : createDrizzleKbSeedPort(dbOrPort as DbClient));

  const baseReport = (): KbSeedReport => ({
    organizationSlug: orgSlug,
    organizationId: null,
    execute,
    databaseModified: false,
    categories: { create: 0, existing: 0, items: [] },
    documents: { create: 0, unchanged: 0, conflict: 0, items: [] },
  });

  const org = await port.findOrgBySlug(orgSlug);
  if (!org) {
    const report = baseReport();
    report.error = `Organization with slug "${orgSlug}" not found. Refusing to create org or import.`;
    return report;
  }

  const existingCategories = await port.listCategories(org.id);
  const existingDocs = await port.listDocuments(org.id);
  const registry = await port.loadRegistry(org.id);

  const catBySlug = new Map(
    existingCategories.map((c) => [c.slug, c] as const)
  );
  const docsById = new Map(existingDocs.map((d) => [d.id, d] as const));
  const docsByTitle = new Map(existingDocs.map((d) => [d.title, d] as const));

  const categoryItems = categoryDefs.map((def) =>
    planCategory(def, catBySlug)
  );
  const documentItems = documentDefs.map((def) =>
    planDocument({
      def,
      registry,
      docsById,
      docsByTitle,
      organizationId: org.id,
    })
  );

  const report: KbSeedReport = {
    organizationSlug: orgSlug,
    organizationId: org.id,
    execute,
    databaseModified: false,
    categories: {
      create: categoryItems.filter((i) => i.action === "CREATE").length,
      existing: categoryItems.filter((i) => i.action === "EXISTING").length,
      items: categoryItems,
    },
    documents: {
      create: documentItems.filter((i) => i.action === "CREATE").length,
      unchanged: documentItems.filter((i) => i.action === "UNCHANGED").length,
      conflict: documentItems.filter((i) => i.action === "CONFLICT").length,
      items: documentItems,
    },
  };

  if (!execute) {
    return report;
  }

  const needsWrite =
    report.categories.create > 0 || report.documents.create > 0;
  if (!needsWrite) {
    return report;
  }

  await port.runInTransaction(async (tx) => {
    const slugToCategoryId = new Map<string, string>();
    for (const item of categoryItems) {
      if (item.action === "EXISTING") {
        slugToCategoryId.set(item.slug, item.categoryId);
      }
    }

    for (const item of categoryItems) {
      if (item.action !== "CREATE") continue;
      const row = await tx.createCategory({
        organizationId: org.id,
        name: item.name,
        slug: item.slug,
      });
      slugToCategoryId.set(item.slug, row.id);
    }

    const nextRegistry: KbSeedRegistry = {
      source: KB_SEED_SOURCE,
      manifestVersion: KB_SEED_MANIFEST_VERSION,
      documents: { ...registry.documents },
    };

    let createdCount = 0;
    for (const item of documentItems) {
      if (item.action !== "CREATE") continue;

      const categoryId = slugToCategoryId.get(item.categorySlug);
      if (!categoryId) {
        throw new Error(
          `Missing category ${item.categorySlug} for document ${item.seedKey}`
        );
      }
      const row = await tx.createDocument({
        organizationId: org.id,
        categoryId,
        title: item.title,
        body: item.body,
      });
      if (row.status !== "DRAFT" || row.version !== 1) {
        throw new Error(
          `Invariant violated for ${item.seedKey}: expected DRAFT v1`
        );
      }
      const versions = await tx.listVersions(row.id);
      if (!versions.some((v) => v.version === 1)) {
        throw new Error(`Missing version 1 for document ${item.seedKey}`);
      }

      nextRegistry.documents[item.seedKey] = {
        documentId: row.id,
        contentHash: item.contentHash,
        versionAtSeed: row.version,
        categorySlug: item.categorySlug,
        title: item.title,
      };

      createdCount += 1;
      if (
        typeof options.failAfterDocumentCreates === "number" &&
        createdCount >= options.failAfterDocumentCreates
      ) {
        throw new Error(
          `Injected failure after ${createdCount} document create(s)`
        );
      }
    }

    await tx.saveRegistry(org.id, nextRegistry);
  });

  report.databaseModified = true;
  return report;
}

/** Re-export empty helper for tests that build registries. */
export { emptyKbSeedRegistry as emptyRegistry };
