import { ArrowRight, Cpu, Database, FileText, Search, ShieldCheck } from 'lucide-react';

const STEPS = [
  {
    number: '01',
    title: 'In-Browser Extraction & Cleaning',
    icon: FileText,
    summary:
      'PDFs are parsed page-by-page inside your browser using pdfjs-dist. Ligatures, broken line-wrap hyphens, and control characters are cleaned while keeping exact page numbers.',
    detail: 'Outputs clean page-tagged text · Zero raw files sent to the LLM',
  },
  {
    number: '02',
    title: '~500-Token Overlapping Chunking',
    icon: Cpu,
    summary:
      'Pages are split on sentence boundaries into ~500-token chunks with an ~80-token overlap window so concepts spanning paragraph edges stay intact.',
    detail: 'Preserves fileName, pageNumber, and chunkIndex metadata',
  },
  {
    number: '03',
    title: 'Gemini Embeddings & IndexedDB Store',
    icon: Database,
    summary:
      'Each chunk is embedded into a dense vector via gemini-embedding-2 and saved alongside its text in your browser’s IndexedDB database.',
    detail: 'Persists across refreshes · Instant subject deletion',
  },
  {
    number: '04',
    title: 'Cosine Similarity Top-5 Retrieval',
    icon: Search,
    summary:
      'When you ask a question, your query is embedded and compared locally against every stored chunk vector using cosine similarity. Only the top 5 matches are retrieved.',
    detail: 'cos(θ) = (A · B) / (‖A‖ ‖B‖) computed directly in-browser',
  },
  {
    number: '05',
    title: 'Strict Grounded Generation',
    icon: ShieldCheck,
    summary:
      'Gemini Flash receives ONLY the top 5 retrieved chunks and your question. It streams cited Markdown/LaTeX answers or says "I couldn’t find this in your notes."',
    detail: 'Applies to Chat, Quizzes, Flashcards, and Evaluation',
  },
];

export function HowItWorksView() {
  return (
    <div className="space-y-8 max-w-5xl">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          How StudyBuddy Works
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          A transparent look at the browser-first Retrieval-Augmented Generation (RAG) architecture.
        </p>
      </header>

      {/* Interactive SVG Pipeline Architecture Diagram */}
      <section className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
          RAG Pipeline Architecture
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-stretch">
          {[
            { label: '1. PDF / TXT', sub: 'pdfjs-dist parse' },
            { label: '2. Chunker', sub: '~500 tok · 80 overlap' },
            { label: '3. Vector DB', sub: 'gemini-embedding-2 + IDB' },
            { label: '4. Top-5 Match', sub: 'Cosine similarity' },
            { label: '5. Gemini Flash', sub: 'Grounded + cited' },
          ].map((node, idx) => (
            <div key={node.label} className="flex items-center gap-2">
              <div className="flex-1 h-full rounded-xl p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-center">
                <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {node.label}
                </p>
                <p className="mt-1 text-xs font-mono text-sky-600 dark:text-sky-400">
                  {node.sub}
                </p>
              </div>
              {idx < 4 && (
                <ArrowRight className="hidden md:block w-4 h-4 text-slate-400 shrink-0" />
              )}
            </div>
          ))}
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Privacy &amp; Grounding Guarantee: Full documents never enter the generation prompt — only the top 5 matching excerpts and your query.
          </span>
          <span className="font-mono text-slate-700 dark:text-slate-300">
            cos(θ) = (A · B) / (‖A‖ ‖B‖)
          </span>
        </div>
      </section>

      {/* Step-by-Step Breakdown */}
      <section className="space-y-4">
        {STEPS.map((step) => {
          const Icon = step.icon;
          return (
            <article
              key={step.number}
              className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 flex flex-col sm:flex-row gap-5 items-start"
            >
              <div className="w-11 h-11 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </div>

              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400 tabular-nums">
                    {step.number}
                  </span>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {step.title}
                  </h3>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {step.summary}
                </p>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 pt-1">
                  {step.detail}
                </p>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
