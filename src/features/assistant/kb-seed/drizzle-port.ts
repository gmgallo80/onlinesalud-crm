import { and, eq } from "drizzle-orm";

import type { DbClient } from "@/db";
import {
  knowledgeCategories,
  knowledgeDocuments,
  knowledgeDocumentVersions,
  organizations,
  settings,
} from "@/db/schema";
import {
  createKnowledgeCategory,
  createKnowledgeDocument,
} from "@/features/assistant/settings-store";
import { KB_SEED_REGISTRY_KEY } from "@/features/assistant/kb-seed/manifest";
import type {
  KbSeedPort,
  KbSeedTxPort,
} from "@/features/assistant/kb-seed/port";
import {
  parseKbSeedRegistry,
  type KbSeedRegistry,
} from "@/features/assistant/kb-seed/registry";

async function saveRegistryOn(
  db: DbClient,
  organizationId: string,
  registry: KbSeedRegistry
): Promise<void> {
  const value = registry as unknown as Record<string, unknown>;
  const [existing] = await db
    .select({ id: settings.id })
    .from(settings)
    .where(
      and(
        eq(settings.organizationId, organizationId),
        eq(settings.key, KB_SEED_REGISTRY_KEY)
      )
    )
    .limit(1);

  if (existing) {
    await db
      .update(settings)
      .set({ value, updatedAt: new Date() })
      .where(eq(settings.id, existing.id));
  } else {
    await db.insert(settings).values({
      organizationId,
      key: KB_SEED_REGISTRY_KEY,
      value,
    });
  }
}

function txPort(db: DbClient): KbSeedTxPort {
  return {
    async createCategory(input) {
      const row = await createKnowledgeCategory(db, input);
      if (!row) throw new Error("createKnowledgeCategory returned empty");
      return {
        id: row.id,
        organizationId: row.organizationId,
        name: row.name,
        slug: row.slug,
      };
    },
    async createDocument(input) {
      const row = await createKnowledgeDocument(db, {
        organizationId: input.organizationId,
        categoryId: input.categoryId,
        title: input.title,
        body: input.body,
        status: "DRAFT",
        userId: null,
      });
      if (!row) throw new Error("createKnowledgeDocument returned empty");
      return {
        id: row.id,
        organizationId: row.organizationId,
        categoryId: row.categoryId,
        title: row.title,
        body: row.body,
        status: row.status,
        version: row.version,
      };
    },
    async listVersions(documentId) {
      const rows = await db
        .select()
        .from(knowledgeDocumentVersions)
        .where(eq(knowledgeDocumentVersions.documentId, documentId));
      return rows.map((r) => ({
        documentId: r.documentId,
        organizationId: r.organizationId,
        version: r.version,
        title: r.title,
        body: r.body,
        status: r.status,
      }));
    },
    async saveRegistry(organizationId, registry) {
      await saveRegistryOn(db, organizationId, registry);
    },
  };
}

export function createDrizzleKbSeedPort(db: DbClient): KbSeedPort {
  return {
    async findOrgBySlug(slug) {
      const [org] = await db
        .select({ id: organizations.id, slug: organizations.slug })
        .from(organizations)
        .where(eq(organizations.slug, slug))
        .limit(1);
      return org ?? null;
    },
    async listCategories(organizationId) {
      const rows = await db
        .select()
        .from(knowledgeCategories)
        .where(eq(knowledgeCategories.organizationId, organizationId));
      return rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        name: r.name,
        slug: r.slug,
      }));
    },
    async listDocuments(organizationId) {
      const rows = await db
        .select()
        .from(knowledgeDocuments)
        .where(eq(knowledgeDocuments.organizationId, organizationId));
      return rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        categoryId: r.categoryId,
        title: r.title,
        body: r.body,
        status: r.status,
        version: r.version,
      }));
    },
    async loadRegistry(organizationId) {
      const [row] = await db
        .select()
        .from(settings)
        .where(
          and(
            eq(settings.organizationId, organizationId),
            eq(settings.key, KB_SEED_REGISTRY_KEY)
          )
        )
        .limit(1);
      return parseKbSeedRegistry(row?.value ?? null);
    },
    async runInTransaction(fn) {
      // DbClient may be Database (has transaction) or already a transaction.
      const maybeTx = db as DbClient & {
        transaction?: <T>(
          cb: (tx: DbClient) => Promise<T>
        ) => Promise<T>;
      };
      if (typeof maybeTx.transaction === "function") {
        return maybeTx.transaction(async (tx) => fn(txPort(tx)));
      }
      return fn(txPort(db));
    },
  };
}
