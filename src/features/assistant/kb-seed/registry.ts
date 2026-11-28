import {
  KB_SEED_MANIFEST_VERSION,
  KB_SEED_SOURCE,
} from "@/features/assistant/kb-seed/manifest";

export type KbSeedRegistryEntry = {
  documentId: string;
  contentHash: string;
  versionAtSeed: number;
  categorySlug: string;
  title: string;
};

export type KbSeedRegistry = {
  source: string;
  manifestVersion: number;
  documents: Record<string, KbSeedRegistryEntry>;
};

export function emptyKbSeedRegistry(): KbSeedRegistry {
  return {
    source: KB_SEED_SOURCE,
    manifestVersion: KB_SEED_MANIFEST_VERSION,
    documents: {},
  };
}

export function parseKbSeedRegistry(
  raw: Record<string, unknown> | null | undefined
): KbSeedRegistry {
  const base = emptyKbSeedRegistry();
  if (!raw || typeof raw !== "object") return base;
  if (raw.source === KB_SEED_SOURCE) {
    base.source = KB_SEED_SOURCE;
  }
  if (typeof raw.manifestVersion === "number") {
    base.manifestVersion = raw.manifestVersion;
  }
  const docs = raw.documents;
  if (docs && typeof docs === "object" && !Array.isArray(docs)) {
    for (const [key, value] of Object.entries(
      docs as Record<string, unknown>
    )) {
      if (!value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      if (
        typeof v.documentId === "string" &&
        typeof v.contentHash === "string" &&
        typeof v.versionAtSeed === "number"
      ) {
        base.documents[key] = {
          documentId: v.documentId,
          contentHash: v.contentHash,
          versionAtSeed: v.versionAtSeed,
          categorySlug: String(v.categorySlug ?? ""),
          title: String(v.title ?? ""),
        };
      }
    }
  }
  return base;
}
