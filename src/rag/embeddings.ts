import type { DocumentChunk, RetrievedChunk } from './types';

/**
 * RAG Step 2 (Embedding Generation):
 * Requests vector embeddings for an array of texts via our server-side
 * Gemini embedding proxy (/api/embed -> gemini-embedding-2).
 */
export async function embedTexts(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
  onProgress?: (completed: number, total: number) => void
): Promise<number[][]> {
  const batchSize = 16;
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await fetch('/api/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: batch, taskType }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Embedding request failed (HTTP ${res.status})`);
    }

    const data = (await res.json()) as { embeddings: number[][] };
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== batch.length) {
      throw new Error('Server returned an unexpected number of embeddings.');
    }

    allEmbeddings.push(...data.embeddings);
    onProgress?.(Math.min(i + batch.length, texts.length), texts.length);
  }

  return allEmbeddings;
}

/**
 * RAG Step 3A (Cosine Similarity):
 * Computes cosine similarity between two dense embedding vectors in [-1, 1].
 * Higher values indicate stronger semantic alignment between query and chunk.
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  const len = Math.min(vecA.length, vecB.length);
  if (len === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < len; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * RAG Step 3B (Top-K Vector Retrieval):
 * Scores all candidate chunks stored in IndexedDB against the query vector
 * and returns the top K (default 5) highest-similarity chunks.
 */
export function retrieveTopK(
  queryEmbedding: number[],
  candidateChunks: DocumentChunk[],
  k = 5
): RetrievedChunk[] {
  const scored: RetrievedChunk[] = candidateChunks.map((chunk) => ({
    ...chunk,
    score: cosineSimilarity(queryEmbedding, chunk.embedding),
  }));

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k);
}
