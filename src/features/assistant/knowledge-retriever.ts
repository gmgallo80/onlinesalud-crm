/**
 * Knowledge retriever — ACTIVE docs only, org-scoped.
 * Lexical search now; embeddings/pgvector interface reserved.
 */

export type KnowledgeHit = {
  documentId: string;
  title: string;
  snippet: string;
  categoryId?: string | null;
  version?: number | null;
  score: number;
};

export type KnowledgeDocRow = {
  id: string;
  organizationId: string;
  categoryId?: string | null;
  title: string;
  body: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  version?: number | null;
};

export interface KnowledgeRetriever {
  search(params: {
    organizationId: string;
    query: string;
    limit?: number;
  }): Promise<KnowledgeHit[]>;
}

/** Future: replace body of LexicalKnowledgeRetriever with pgvector. */
export interface EmbeddingKnowledgeStore {
  upsertEmbedding(documentId: string, vector: number[]): Promise<void>;
  similaritySearch(
    organizationId: string,
    vector: number[],
    limit: number
  ): Promise<KnowledgeHit[]>;
}

export class LexicalKnowledgeRetriever implements KnowledgeRetriever {
  constructor(private readonly docs: KnowledgeDocRow[]) {}

  async search(params: {
    organizationId: string;
    query: string;
    limit?: number;
  }): Promise<KnowledgeHit[]> {
    const limit = Math.min(params.limit ?? 5, 10);
    const q = params.query.trim().toLowerCase();
    if (!q) return [];

    const tokens = q.split(/\s+/).filter((t) => t.length > 1);
    const hits: KnowledgeHit[] = [];

    for (const doc of this.docs) {
      if (doc.organizationId !== params.organizationId) continue;
      if (doc.status !== "ACTIVE") continue;
      const hay = `${doc.title}\n${doc.body}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      if (score === 0) continue;
      const idx = hay.indexOf(tokens[0] ?? q);
      const start = Math.max(0, idx - 40);
      const snippet = doc.body.slice(start, start + 160);
      hits.push({
        documentId: doc.id,
        title: doc.title,
        snippet,
        categoryId: doc.categoryId,
        version: doc.version ?? null,
        score,
      });
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

/** Stub for future embeddings — not wired to any provider. */
export class NoopEmbeddingStore implements EmbeddingKnowledgeStore {
  async upsertEmbedding(): Promise<void> {
    /* reserved for pgvector */
  }
  async similaritySearch(): Promise<KnowledgeHit[]> {
    return [];
  }
}
