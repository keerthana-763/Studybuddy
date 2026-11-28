import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Eye,
  FileText,
  MessageSquareText,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getAllChunks, getAllFlashcards, getChunksForSubject } from '../rag/db';
import { indexDocumentFile } from '../rag/pipeline';
import type { DocumentChunk, IndexingProgress, SubjectDoc } from '../rag/types';

interface LibraryViewProps {
  subjects: SubjectDoc[];
  onRefreshLibrary: () => Promise<void>;
  onDeleteSubject: (subjectId: string) => Promise<void>;
  onOpenChatForSubject: (subjectId: string) => void;
}

const SAMPLE_NOTES_TEXT = `Cellular Respiration and Bioenergetics — Study Notes

1. Overview of Cellular Respiration
Cellular respiration is the set of metabolic reactions that convert biochemical energy from nutrients such as glucose into adenosine triphosphate (ATP), releasing waste products. The overall balanced equation for aerobic cellular respiration of glucose is:
C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O + Energy (approximately 30 to 32 ATP per glucose molecule).

2. Glycolysis (Cytosol)
Glycolysis occurs in the cytosol and does not require oxygen (anaerobic). One 6-carbon glucose molecule is split into two 3-carbon pyruvate molecules.
- Investment phase: Uses 2 ATP to phosphorylate glucose and intermediates (catalyzed by hexokinase and phosphofructokinase-1, the primary rate-limiting enzyme).
- Payoff phase: Produces 4 ATP via substrate-level phosphorylation and 2 NADH.
- Net yield of glycolysis per glucose: 2 Pyruvate, 2 net ATP, and 2 NADH.

3. Pyruvate Oxidation and the Citric Acid Cycle (Mitochondrial Matrix)
In the presence of oxygen, pyruvate enters the mitochondrial matrix and is converted into Acetyl-CoA by the pyruvate dehydrogenase complex, releasing 1 CO2 and generating 1 NADH per pyruvate (2 CO2 and 2 NADH per glucose).
The Citric Acid Cycle (Krebs Cycle) oxidizes each Acetyl-CoA through eight enzymatic steps. Per turn of the cycle (one Acetyl-CoA), it generates 3 NADH, 1 FADH2, 1 GTP (or ATP), and 2 CO2. Because one glucose yields two Acetyl-CoA molecules, the total yield per glucose from the Citric Acid Cycle is 6 NADH, 2 FADH2, 2 ATP, and 4 CO2.

4. Oxidative Phosphorylation and Chemiosmosis (Inner Mitochondrial Membrane)
Oxidative phosphorylation consists of the Electron Transport Chain (ETC) and chemiosmosis.
- NADH donates electrons to Complex I, while FADH2 donates electrons to Complex II (succinate dehydrogenase).
- As electrons pass through Complexes I, III, and IV toward the terminal electron acceptor O2 (forming H2O), protons (H+) are pumped from the mitochondrial matrix into the intermembrane space, creating an electrochemical proton gradient (proton-motive force).
- Protons flow back into the matrix through ATP synthase, driving the rotary synthesis of ATP from ADP and inorganic phosphate (Pi). Each NADH yields roughly 2.5 ATP, and each FADH2 yields roughly 1.5 ATP.

5. Anaerobic Pathways: Fermentation
When oxygen is absent, oxidative phosphorylation halts and NAD+ must be regenerated so glycolysis can continue.
- Lactic acid fermentation: Pyruvate is reduced directly by NADH to form lactate, regenerating NAD+ (occurs in human skeletal muscle during intense exercise).
- Alcohol fermentation: Pyruvate is decarboxylated to acetaldehyde (releasing CO2) and then reduced by NADH to ethanol, regenerating NAD+ (occurs in yeast).

6. Laws of Thermodynamics in Metabolism
- First Law of Thermodynamics: Energy cannot be created or destroyed, only transformed from one form to another (e.g., chemical bond energy in glucose into ATP and heat).
- Second Law of Thermodynamics: Every energy transfer increases the entropy (disorder) of the universe. Gibbs free energy change (Delta G = Delta H - T * Delta S) determines spontaneity: exergonic reactions have negative Delta G and release free energy, whereas endergonic reactions have positive Delta G and require energy input (often coupled to ATP hydrolysis, which has Delta G ≈ -30.5 kJ/mol under standard conditions).`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LibraryView({
  subjects,
  onRefreshLibrary,
  onDeleteSubject,
  onOpenChatForSubject,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [progressQueue, setProgressQueue] = useState<IndexingProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [inspectSubject, setInspectSubject] = useState<SubjectDoc | null>(null);
  const [inspectChunks, setInspectChunks] = useState<DocumentChunk[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [allChunks, setAllChunks] = useState<DocumentChunk[]>([]);
  const [topicsBySubject, setTopicsBySubject] = useState<Record<string, string[]>>({});

  useEffect(() => {
    let active = true;
    Promise.all([getAllChunks(), getAllFlashcards()])
      .then(([chunks, cards]) => {
        if (!active) return;
        setAllChunks(chunks);
        const topicMap: Record<string, Set<string>> = {};
        for (const card of cards) {
          if (!topicMap[card.subjectId]) topicMap[card.subjectId] = new Set();
          if (card.topicTag) topicMap[card.subjectId].add(card.topicTag);
        }
        const normalized: Record<string, string[]> = {};
        for (const [id, set] of Object.entries(topicMap)) {
          normalized[id] = Array.from(set);
        }
        setTopicsBySubject(normalized);
      })
      .catch(() => {
        // Non-fatal; filename filtering still works if IndexedDB read fails
      });
    return () => {
      active = false;
    };
  }, [subjects]);

  const chunksBySubject = useMemo(() => {
    const map: Record<string, DocumentChunk[]> = {};
    for (const chunk of allChunks) {
      if (!map[chunk.subjectId]) map[chunk.subjectId] = [];
      map[chunk.subjectId].push(chunk);
    }
    return map;
  }, [allChunks]);

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return subjects.map((subj) => ({ subj, matchSnippet: null as string | null, matchPage: null as number | null }));
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const results: { subj: SubjectDoc; matchSnippet: string | null; matchPage: number | null }[] = [];

    for (const subj of subjects) {
      const nameLower = subj.name.toLowerCase();
      const topics = topicsBySubject[subj.id] || [];
      const topicsLower = topics.join(' ').toLowerCase();
      const chunks = chunksBySubject[subj.id] || [];

      const nameMatches = terms.every((t) => nameLower.includes(t));
      const topicMatches = terms.every((t) => topicsLower.includes(t));

      // Check individual chunks first for exact/multi-term topic match, then fallback across full subject corpus
      let matchedChunk: DocumentChunk | undefined;
      for (const chunk of chunks) {
        const lowerText = chunk.text.toLowerCase();
        if (terms.every((t) => lowerText.includes(t))) {
          matchedChunk = chunk;
          break;
        }
      }

      const fullCorpusLower = `${nameLower} ${topicsLower} ${chunks.map((c) => c.text.toLowerCase()).join(' ')}`;
      const corpusMatches = terms.every((t) => fullCorpusLower.includes(t));

      if (nameMatches || topicMatches || matchedChunk || corpusMatches) {
        let matchSnippet: string | null = null;
        let matchPage: number | null = null;

        if (matchedChunk) {
          const idx = matchedChunk.text.toLowerCase().indexOf(terms[0]);
          const start = Math.max(0, idx - 35);
          const end = Math.min(matchedChunk.text.length, start + 115);
          const prefix = start > 0 ? '...' : '';
          const suffix = end < matchedChunk.text.length ? '...' : '';
          matchSnippet = `${prefix}${matchedChunk.text.slice(start, end).trim()}${suffix}`;
          matchPage = matchedChunk.pageNumber;
        } else if (topicMatches && topics.length > 0) {
          const hitTopic = topics.find((tp) => terms.some((t) => tp.toLowerCase().includes(t)));
          if (hitTopic) matchSnippet = `Topic: ${hitTopic}`;
        }

        results.push({ subj, matchSnippet, matchPage });
      }
    }

    return results;
  }, [subjects, searchQuery, chunksBySubject, topicsBySubject]);

  const processFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith('.pdf') || lower.endsWith('.txt') || lower.endsWith('.md');
    });

    if (fileArray.length === 0) {
      setError('Please select PDF (.pdf), text (.txt), or Markdown (.md) study files.');
      return;
    }

    setError(null);
    for (const file of fileArray) {
      try {
        await indexDocumentFile(file, (prog) => setProgressQueue(prog));
        await onRefreshLibrary();
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to index ${file.name}`);
      }
    }
    setProgressQueue(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const handleLoadSampleNotes = async () => {
    const sampleFile = new File([SAMPLE_NOTES_TEXT], 'Cellular_Respiration_Notes.txt', {
      type: 'text/plain',
    });
    await processFiles([sampleFile]);
  };

  const handleInspect = async (subject: SubjectDoc) => {
    setInspectSubject(subject);
    setLoadingChunks(true);
    try {
      const chunks = await getChunksForSubject(subject.id);
      setInspectChunks(chunks);
    } finally {
      setLoadingChunks(false);
    }
  };

  const handleDelete = async (subjectId: string) => {
    setDeletingId(subjectId);
    try {
      await onDeleteSubject(subjectId);
      if (inspectSubject?.id === subjectId) {
        setInspectSubject(null);
        setInspectChunks([]);
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Study Library
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload PDFs or text notes. Everything is chunked, embedded with Gemini, and stored locally in IndexedDB.
          </p>
        </div>

        {subjects.length > 0 && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(progressQueue)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Files</span>
          </button>
        )}
      </header>

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-2xl border-2 border-dashed p-8 text-center transition-colors backdrop-blur-md ${
          isDragging
            ? 'border-sky-500 bg-sky-500/10'
            : 'border-slate-300 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/55 hover:border-slate-400 dark:hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void processFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <div className="mx-auto flex flex-col items-center max-w-md">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-4">
            <Upload className="w-6 h-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Drop your study PDFs or notes here
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Supports multi-file upload (.pdf, .txt, .md). Text extraction and vector similarity run right in your browser.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={Boolean(progressQueue)}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              Choose Files
            </button>

            <button
              type="button"
              onClick={() => void handleLoadSampleNotes()}
              disabled={Boolean(progressQueue)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 text-sky-500" />
              <span>Load Sample Biology Notes</span>
            </button>
          </div>
        </div>
      </div>

      {/* Indexing Progress Bar */}
      {progressQueue && (
        <div
          role="status"
          className="rounded-2xl p-5 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md border border-sky-500/30 space-y-3"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Indexing {progressQueue.fileName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {progressQueue.detail}
              </p>
            </div>
            <span className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400 tabular-nums shrink-0">
              {progressQueue.percent}%
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-all duration-300"
              style={{ width: `${progressQueue.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 text-sm"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-medium">Indexing error</p>
            <p className="mt-0.5 text-rose-700 dark:text-rose-300">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 hover:bg-rose-200/50 dark:hover:bg-rose-900/50 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Subject Search Bar + Grid or Friendly Empty State */}
      {subjects.length === 0 ? (
        <div className="rounded-2xl p-10 text-center bg-white/70 dark:bg-slate-900/50 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Your study library is empty
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Upload lecture PDFs, textbook chapters, or Markdown study guides above — or load our sample Cellular Respiration notes to test the full RAG pipeline immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Search Input */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by file name or topic inside notes..."
                aria-label="Search library subjects and indexed topics"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl text-sm bg-white/85 dark:bg-slate-900/75 border border-slate-300 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-2.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {searchQuery.trim()
                ? `Showing ${filteredSubjects.length} of ${subjects.length} ${subjects.length === 1 ? 'subject' : 'subjects'}`
                : `${subjects.length} ${subjects.length === 1 ? 'subject' : 'subjects'} indexed`}
            </p>
          </div>

          {filteredSubjects.length === 0 ? (
            <div className="rounded-2xl p-8 text-center bg-white/70 dark:bg-slate-900/50 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
              <Search className="w-7 h-7 text-slate-400 mx-auto mb-2.5" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                No matching subjects found
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Nothing matched &ldquo;{searchQuery.trim()}&rdquo; in file names or indexed note content.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 px-4 py-2 rounded-xl text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredSubjects.map(({ subj, matchSnippet, matchPage }) => (
                <article
                  key={subj.id}
                  className="group rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 flex flex-col justify-between gap-4 transition-colors hover:border-slate-300 dark:hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(subj.id)}
                        disabled={deletingId === subj.id}
                        aria-label={`Delete ${subj.name}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <h3
                      className="mt-3.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100 line-clamp-2"
                      title={subj.name}
                    >
                      {subj.name}
                    </h3>

                    {/* Zero-pill metadata line */}
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {subj.fileType.toUpperCase()} · {subj.pageCount}{' '}
                      {subj.pageCount === 1 ? 'page' : 'pages'} · {subj.chunkCount} chunks ·{' '}
                      {formatBytes(subj.sizeBytes)}
                    </p>

                    {matchSnippet && (
                      <p className="mt-2.5 text-xs text-sky-700 dark:text-sky-300/90 line-clamp-2 leading-relaxed">
                        {matchPage ? `p. ${matchPage} · ` : ''}
                        {matchSnippet}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleInspect(subj)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect Chunks</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenChatForSubject(subj.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600/12 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap"
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                      <span>Ask Notes</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Chunk Inspector Modal */}
      {inspectSubject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setInspectSubject(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[82vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {inspectSubject.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {inspectSubject.chunkCount} indexed vector chunks · {inspectSubject.pageCount} pages
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSubject(null)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {loadingChunks ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              ) : (
                inspectChunks.map((chunk) => (
                  <div
                    key={chunk.id}
                    className="pb-4 border-b border-slate-200/70 dark:border-slate-800/80 last:border-0"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400 mb-1.5 tabular-nums">
                      <span>
                        Chunk #{chunk.chunkIndex + 1} · Page {chunk.pageNumber}
                      </span>
                      <span>
                        ~{chunk.tokenEstimate} tokens · {chunk.embedding.length}d vector
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {chunk.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
