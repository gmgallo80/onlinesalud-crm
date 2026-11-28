import type { KbSeedRegistry } from "@/features/assistant/kb-seed/seed-kb";

export type KbSeedOrg = { id: string; slug: string };

export type KbSeedCategoryRow = {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
};

export type KbSeedDocumentRow = {
  id: string;
  organizationId: string;
  categoryId: string | null;
  title: string;
  body: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  version: number;
};

export type KbSeedVersionRow = {
  documentId: string;
  organizationId: string;
  version: number;
  title: string;
  body: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
};

export type KbSeedTxPort = {
  createCategory(input: {
    organizationId: string;
    name: string;
    slug: string;
  }): Promise<KbSeedCategoryRow>;
  createDocument(input: {
    organizationId: string;
    categoryId: string;
    title: string;
    body: string;
  }): Promise<KbSeedDocumentRow>;
  listVersions(documentId: string): Promise<KbSeedVersionRow[]>;
  saveRegistry(
    organizationId: string,
    registry: KbSeedRegistry
  ): Promise<void>;
};

export type KbSeedPort = {
  findOrgBySlug(slug: string): Promise<KbSeedOrg | null>;
  listCategories(organizationId: string): Promise<KbSeedCategoryRow[]>;
  listDocuments(organizationId: string): Promise<KbSeedDocumentRow[]>;
  loadRegistry(organizationId: string): Promise<KbSeedRegistry>;
  runInTransaction<T>(fn: (tx: KbSeedTxPort) => Promise<T>): Promise<T>;
};
