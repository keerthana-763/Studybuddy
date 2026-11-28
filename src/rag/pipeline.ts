import { chunkPages } from './chunker';
import {
  getAllChunks,
  getChunksForSubject,
  saveSubjectWithChunks,
} from './db';
import { embedTexts, retrieveTopK } from './embeddings';
import { extractPagesFromFile } from './pdfParser';
import type {
  DocumentChunk,
  IndexingProgress,
  RetrievedChunk,
  SubjectDoc,
} from './types';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Full Browser-Side RAG Indexing Pipeline:
 * 1. Extract text page-by-page from PDF / TXT / MD in browser
 * 2. Chunk into ~500-token overlapping windows with page metadata
 * 3. Embed each chunk via Gemini embedding model (gemini-embedding-2)
 * 4. Persist subject metadata and dense vectors in IndexedDB
 */
export async function indexDocumentFile(
  file: File,
  onProgress: (progress: IndexingProgress) => void
): Promise<SubjectDoc> {
  onProgress({
    fileName: file.name,
    stage: 'extracting',
    percent: 5,
    detail: 'Extracting text pages...',
  });

  const { pages, fileType } = await extractPagesFromFile(file, (pct, detail) => {
    onProgress({
      fileName: file.name,
      stage: 'extracting',
      percent: Math.round(5 + pct * 0.2),
      detail,
    });
  });

  onProgress({
    fileName: file.name,
    stage: 'chunking',
    percent: 28,
    detail: `Splitting ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} into ~500-token chunks...`,
  });

  const drafts = chunkPages(pages, 500, 80);
  if (drafts.length === 0) {
    throw new Error(`No usable text chunks could be created from "${file.name}".`);
  }

  onProgress({
    fileName: file.name,
    stage: 'embedding',
    percent: 35,
    detail: `Embedding 0 of ${drafts.length} chunks...`,
  });

  const embeddings = await embedTexts(
    drafts.map((d) => d.text),
    'RETRIEVAL_DOCUMENT',
    (completed, total) => {
      const pct = 35 + Math.round((completed / total) * 55);
      onProgress({
        fileName: file.name,
        stage: 'embedding',
        percent: pct,
        detail: `Embedded ${completed} of ${total} chunks`,
      });
    }
  );

  onProgress({
    fileName: file.name,
    stage: 'saving',
    percent: 94,
    detail: 'Storing vectors in IndexedDB...',
  });

  const subjectId = createId('subj');
  const subject: SubjectDoc = {
    id: subjectId,
    name: file.name,
    fileType,
    sizeBytes: file.size,
    pageCount: pages.length,
    chunkCount: drafts.length,
    createdAt: Date.now(),
  };

  const chunks: DocumentChunk[] = drafts.map((draft, idx) => ({
    id: `${subjectId}_c${idx}`,
    subjectId,
    fileName: file.name,
    pageNumber: draft.pageNumber,
    chunkIndex: draft.chunkIndex,
    text: draft.text,
    tokenEstimate: draft.tokenEstimate,
    embedding: embeddings[idx],
  }));

  await saveSubjectWithChunks(subject, chunks);

  onProgress({
    fileName: file.name,
    stage: 'done',
    percent: 100,
    detail: `Indexed ${chunks.length} chunks across ${pages.length} pages`,
  });

  return subject;
}

/**
 * RAG Retrieval Pipeline:
 * 1. Embed the student's query with taskType = RETRIEVAL_QUERY
 * 2. Load candidate chunk vectors from IndexedDB (scoped to selected subject or all)
 * 3. Compute cosine similarity and return the top K (default 5) chunks
 */
export async function retrieveRelevantChunks(
  query: string,
  subjectId: string | 'all',
  k = 5
): Promise<RetrievedChunk[]> {
  const candidates =
    subjectId === 'all' ? await getAllChunks() : await getChunksForSubject(subjectId);

  if (candidates.length === 0) {
    return [];
  }

  const [queryEmbedding] = await embedTexts([query], 'RETRIEVAL_QUERY');
  return retrieveTopK(queryEmbedding, candidates, k);
}

/**
 * Selects representative chunks for Quiz or Flashcard generation.
 * When a topic query is given, performs real cosine-similarity retrieval;
 * otherwise samples evenly across the selected subject's chunks.
 */
export async function selectStudyChunks(
  subjectId: string | 'all',
  topicQuery?: string,
  k = 6
): Promise<RetrievedChunk[]> {
  if (topicQuery && topicQuery.trim()) {
    return retrieveRelevantChunks(topicQuery.trim(), subjectId, k);
  }

  const candidates =
    subjectId === 'all' ? await getAllChunks() : await getChunksForSubject(subjectId);

  if (candidates.length === 0) return [];
  if (candidates.length <= k) {
    return candidates.map((c) => ({ ...c, score: 1 }));
  }

  const step = candidates.length / k;
  const sampled: RetrievedChunk[] = [];
  for (let i = 0; i < k; i++) {
    const idx = Math.min(candidates.length - 1, Math.floor(i * step));
    sampled.push({ ...candidates[idx], score: 1 });
  }
  return sampled;
}
