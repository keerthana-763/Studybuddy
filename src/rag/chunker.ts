import type { ExtractedPage } from './pdfParser';

export interface TextChunkDraft {
  pageNumber: number;
  chunkIndex: number;
  text: string;
  tokenEstimate: number;
}

/**
 * Approximates token count (1 token ≈ 0.75 English words / ~4 characters).
 */
export function estimateTokens(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words * 1.33));
}

/**
 * RAG Step 1B (Overlapping Text Chunking):
 * Splits extracted document pages into ~500-token chunks (~375 words) with
 * ~80-token overlap (~60 words) between consecutive chunks so ideas spanning
 * boundaries aren't severed during retrieval.
 */
export function chunkPages(
  pages: ExtractedPage[],
  targetTokens = 500,
  overlapTokens = 80
): TextChunkDraft[] {
  const maxWordsPerChunk = Math.max(120, Math.floor(targetTokens / 1.33)); // ~375 words
  const overlapWords = Math.max(20, Math.floor(overlapTokens / 1.33)); // ~60 words

  const drafts: TextChunkDraft[] = [];
  let globalChunkIndex = 0;

  for (const page of pages) {
    // Break page text into sentences so chunks end cleanly when possible
    const sentences = page.text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (sentences.length === 0) continue;

    let currentSentences: string[] = [];
    let currentWordCount = 0;

    for (const sentence of sentences) {
      const sentenceWords = sentence.split(/\s+/).filter(Boolean);

      // Handle unusually long single sentences / unpunctuated blocks
      if (sentenceWords.length > maxWordsPerChunk) {
        if (currentSentences.length > 0) {
          const chunkText = currentSentences.join(' ').trim();
          drafts.push({
            pageNumber: page.pageNumber,
            chunkIndex: globalChunkIndex++,
            text: chunkText,
            tokenEstimate: estimateTokens(chunkText),
          });
          currentSentences = [];
          currentWordCount = 0;
        }

        const step = Math.max(40, maxWordsPerChunk - overlapWords);
        for (let i = 0; i < sentenceWords.length; i += step) {
          const piece = sentenceWords.slice(i, i + maxWordsPerChunk).join(' ').trim();
          if (piece) {
            drafts.push({
              pageNumber: page.pageNumber,
              chunkIndex: globalChunkIndex++,
              text: piece,
              tokenEstimate: estimateTokens(piece),
            });
          }
          if (i + maxWordsPerChunk >= sentenceWords.length) break;
        }
        continue;
      }

      if (currentWordCount + sentenceWords.length > maxWordsPerChunk && currentSentences.length > 0) {
        const chunkText = currentSentences.join(' ').trim();
        drafts.push({
          pageNumber: page.pageNumber,
          chunkIndex: globalChunkIndex++,
          text: chunkText,
          tokenEstimate: estimateTokens(chunkText),
        });

        // Build overlap window from the trailing sentences of the just-emitted chunk
        const overlapBucket: string[] = [];
        let overlapCount = 0;
        for (let j = currentSentences.length - 1; j >= 0; j--) {
          const w = currentSentences[j].split(/\s+/).filter(Boolean).length;
          if (overlapCount + w > overlapWords && overlapBucket.length > 0) break;
          overlapBucket.unshift(currentSentences[j]);
          overlapCount += w;
        }

        currentSentences = [...overlapBucket, sentence];
        currentWordCount = overlapCount + sentenceWords.length;
      } else {
        currentSentences.push(sentence);
        currentWordCount += sentenceWords.length;
      }
    }

    if (currentSentences.length > 0) {
      const remainder = currentSentences.join(' ').trim();
      if (remainder) {
        drafts.push({
          pageNumber: page.pageNumber,
          chunkIndex: globalChunkIndex++,
          text: remainder,
          tokenEstimate: estimateTokens(remainder),
        });
      }
    }
  }

  return drafts;
}
