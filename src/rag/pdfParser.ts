import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Configure pdf.js legacy worker locally using Vite's asset URL so PDF extraction works across all browsers.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

/**
 * Cleans raw extracted text so it is well-formed for ~500-token chunking:
 * - Normalizes Unicode compatibility ligatures (e.g. "ﬁ" -> "fi")
 * - Strips invisible control & zero-width characters
 * - Rejoins hyphenated words broken across PDF line wraps
 * - Collapses redundant whitespace while preserving clean paragraph breaks
 */
export function cleanExtractedText(raw: string): string {
  return raw
    .normalize('NFKC')
    // Remove control chars except \n and \t, plus zero-width characters
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    // Normalize CRLF/CR to LF
    .replace(/\r\n?/g, '\n')
    // Rejoin words split by end-of-line hyphens (e.g., "photo-\nsynthesis" -> "photosynthesis")
    .replace(/([a-zA-Z])-\s*\n\s*([a-zA-Z])/g, '$1$2')
    // Collapse horizontal whitespace runs
    .replace(/[ \t]+/g, ' ')
    // Trim spaces around newlines
    .replace(/ *\n */g, '\n')
    // Collapse 3+ consecutive newlines into a single paragraph break
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Reconstructs readable lines and paragraphs from pdfjs-dist TextContent items
 * using each item's Y-coordinate baseline and `hasEOL` marker.
 */
function reconstructPdfPageText(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as PdfTextItemLike;
    const text = typeof item.str === 'string' ? item.str : '';
    const y = Array.isArray(item.transform) && typeof item.transform[5] === 'number'
      ? item.transform[5]
      : null;

    if (lastY !== null && y !== null) {
      const yDelta = Math.abs(y - lastY);
      // Large vertical jump indicates a new paragraph
      if (yDelta > 16) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        lines.push('');
        currentLine = '';
      } else if (yDelta > 3) {
        // Normal line break
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
      }
    }

    if (text) {
      if (currentLine && !currentLine.endsWith(' ') && !text.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += text;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = '';
      lastY = null;
    } else if (y !== null) {
      lastY = y;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return cleanExtractedText(lines.join('\n'));
}

/**
 * RAG Step 1A (Document Extraction & Cleaning):
 * Extracts text page-by-page from an uploaded PDF via pdfjs-dist, or splits
 * plain-text/Markdown files into logical ~400-word pages, cleaning and preparing
 * every page for overlapping chunking.
 */
export async function extractPagesFromFile(
  file: File,
  onProgress?: (percent: number, detail: string) => void
): Promise<{ pages: ExtractedPage[]; fileType: 'pdf' | 'txt' | 'md' }> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const pages: ExtractedPage[] = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const cleanedPageText = reconstructPdfPageText(textContent.items);

      if (cleanedPageText.length > 0) {
        pages.push({ pageNumber: pageNum, text: cleanedPageText });
      }

      if (onProgress) {
        const pct = Math.round((pageNum / totalPages) * 100);
        onProgress(pct, `Extracting & cleaning page ${pageNum} of ${totalPages}`);
      }
    }

    if (pages.length === 0) {
      throw new Error(
        `No selectable text found in "${file.name}". Scanned image-only PDFs require OCR before uploading.`
      );
    }

    return { pages, fileType: 'pdf' };
  }

  // Plain text or Markdown notes
  const rawText = await file.text();
  const cleaned = cleanExtractedText(rawText);
  if (!cleaned) {
    throw new Error(`"${file.name}" appears to be empty.`);
  }

  const fileType: 'txt' | 'md' = lower.endsWith('.md') ? 'md' : 'txt';

  // Split long text files into logical ~400-word sections so citations carry meaningful page numbers
  const words = cleaned.split(/\s+/);
  const wordsPerLogicalPage = 400;
  const pages: ExtractedPage[] = [];

  for (let i = 0; i < words.length; i += wordsPerLogicalPage) {
    const sliceText = words.slice(i, i + wordsPerLogicalPage).join(' ').trim();
    if (sliceText) {
      pages.push({
        pageNumber: Math.floor(i / wordsPerLogicalPage) + 1,
        text: sliceText,
      });
    }
  }

  onProgress?.(100, `Cleaned ${pages.length} logical ${pages.length === 1 ? 'page' : 'pages'}`);
  return { pages, fileType };
}
