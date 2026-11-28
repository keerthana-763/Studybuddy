import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { retrieveRelevantChunks } from '../rag/pipeline';
import type { EvaluationCase, EvaluationResult, SubjectDoc } from '../rag/types';

interface EvaluationViewProps {
  subjects: SubjectDoc[];
  onGoToLibrary: () => void;
}

const SAMPLE_EVAL_TEXT = `Where does glycolysis take place in the cell, and does it require oxygen? | Glycolysis occurs in the cytosol and does not require oxygen (anaerobic).
What is the net ATP and NADH yield of glycolysis per glucose molecule? | Glycolysis yields 2 net ATP, 2 NADH, and 2 pyruvate molecules per glucose.
Which enzyme is the primary rate-limiting enzyme of glycolysis? | Phosphofructokinase-1 (PFK-1) is the primary rate-limiting enzyme of glycolysis.
What does the Citric Acid Cycle produce per turn (one Acetyl-CoA)? | Each turn generates 3 NADH, 1 FADH2, 1 GTP (or ATP), and 2 CO2.
Which complexes in the Electron Transport Chain pump protons across the inner mitochondrial membrane? | Complexes I, III, and IV pump protons from the matrix into the intermembrane space.
What is the terminal electron acceptor in aerobic oxidative phosphorylation? | Oxygen (O2) is the terminal electron acceptor, forming water (H2O).
Approximately how much ATP does each NADH and FADH2 yield during oxidative phosphorylation? | Each NADH yields roughly 2.5 ATP and each FADH2 yields roughly 1.5 ATP.
How does lactic acid fermentation regenerate NAD+ in human muscle cells? | Pyruvate is reduced directly by NADH to form lactate, regenerating NAD+.
What is the formula for Gibbs free energy change and what does a negative Delta G mean? | Delta G = Delta H - T * Delta S; a negative Delta G means an exergonic reaction that releases free energy.
What is the standard free energy change (Delta G) of ATP hydrolysis? | ATP hydrolysis has a standard Delta G of approximately -30.5 kJ/mol.`;

function parseEvaluationLines(raw: string): EvaluationCase[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const sepIndex = line.indexOf('|');
      if (sepIndex === -1) return null;
      const question = line.slice(0, sepIndex).trim();
      const expectedAnswer = line.slice(sepIndex + 1).trim();
      if (!question || !expectedAnswer) return null;
      return {
        id: `eval_${idx}`,
        question,
        expectedAnswer,
      };
    })
    .filter((item): item is EvaluationCase => item !== null);
}

export function EvaluationView({ subjects, onGoToLibrary }: EvaluationViewProps) {
  const [subjectId, setSubjectId] = useState<string>('all');
  const [rawInput, setRawInput] = useState<string>(SAMPLE_EVAL_TEXT);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [results, setResults] = useState<EvaluationResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  const parsedCases = parseEvaluationLines(rawInput);

  const handleRunEvaluation = async () => {
    if (subjects.length === 0 || parsedCases.length === 0 || running) return;
    const casesToRun = parsedCases.slice(0, 20);

    setRunning(true);
    setError(null);
    setResults([]);
    setProgress({ current: 0, total: casesToRun.length });

    const collected: EvaluationResult[] = [];

    try {
      for (let i = 0; i < casesToRun.length; i++) {
        const testCase = casesToRun[i];
        setProgress({ current: i + 1, total: casesToRun.length });

        const topChunks = await retrieveRelevantChunks(testCase.question, subjectId, 5);

        const res = await fetch('/api/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: testCase.question,
            expectedAnswer: testCase.expectedAnswer,
            chunks: topChunks.map((c) => ({
              id: c.id,
              fileName: c.fileName,
              pageNumber: c.pageNumber,
              text: c.text,
              score: c.score,
            })),
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `Evaluation failed on question ${i + 1}`);
        }

        const data = (await res.json()) as {
          generatedAnswer: string;
          retrievalHit: boolean;
          accuracyScore: number;
          isAccurate: boolean;
          reason: string;
        };

        collected.push({
          id: testCase.id,
          question: testCase.question,
          expectedAnswer: testCase.expectedAnswer,
          generatedAnswer: data.generatedAnswer,
          retrievalHit: data.retrievalHit,
          accuracyScore: data.accuracyScore,
          isAccurate: data.isAccurate,
          reason: data.reason,
          topSources: topChunks.map((c) => ({
            fileName: c.fileName,
            pageNumber: c.pageNumber,
            score: c.score,
            text: c.text,
          })),
        });

        setResults([...collected]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed.');
    } finally {
      setRunning(false);
    }
  };

  if (subjects.length === 0) {
    return (
      <div className="rounded-2xl p-10 text-center bg-white/75 dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 max-w-2xl mx-auto mt-8">
        <BookOpen className="w-9 h-9 text-sky-500 mx-auto mb-3" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Upload study material before evaluating RAG
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          The Evaluation panel tests retrieval hit rate and answer accuracy against your indexed study chunks.
        </p>
        <button
          type="button"
          onClick={onGoToLibrary}
          className="mt-5 px-5 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
        >
          Go to Library
        </button>
      </div>
    );
  }

  const retrievalHits = results.filter((r) => r.retrievalHit).length;
  const accurateAnswers = results.filter((r) => r.isAccurate).length;
  const hitRate = results.length ? Math.round((retrievalHits / results.length) * 100) : 0;
  const accuracyRate = results.length ? Math.round((accurateAnswers / results.length) * 100) : 0;
  const avgScore = results.length
    ? Math.round(results.reduce((s, r) => s + r.accuracyScore, 0) / results.length)
    : 0;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          RAG Evaluation Panel
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Benchmark up to 20 test questions through the live embedding + cosine retrieval + Gemini Flash pipeline.
        </p>
      </header>

      {/* Input Panel */}
      <section className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <label
              htmlFor="eval-textarea"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Test Cases (one per line: Question | Expected Answer)
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {parsedCases.length} valid test {parsedCases.length === 1 ? 'pair' : 'pairs'} detected (runs up to 20 per batch)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">All Subjects ({subjects.length})</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setRawInput(SAMPLE_EVAL_TEXT)}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-500" />
              <span>Load 10 Sample Questions</span>
            </button>
          </div>
        </div>

        <textarea
          id="eval-textarea"
          rows={9}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="What is the net ATP yield of glycolysis? | 2 net ATP and 2 NADH per glucose."
          className="w-full px-4 py-3 rounded-xl text-xs font-mono leading-relaxed bg-white dark:bg-slate-950/70 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-4">
          {running ? (
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{
                    width: `${progress.total ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                  }}
                />
              </div>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Evaluating {progress.current} / {progress.total}
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Measures top-5 retrieval hit rate and grounded answer accuracy
            </span>
          )}

          <button
            type="button"
            onClick={() => void handleRunEvaluation()}
            disabled={running || parsedCases.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {running ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Running Benchmark...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Run RAG Evaluation</span>
              </>
            )}
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 text-sm"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Results Summary */}
      {results.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Retrieval Hit Rate (Top-5)
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {hitRate}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {retrievalHits} / {results.length} questions retrieved target facts
              </p>
            </div>

            <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Answer Accuracy (&ge; 70 score)
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {accuracyRate}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {accurateAnswers} / {results.length} answers matched expected
              </p>
            </div>

            <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Mean Grader Score
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {avgScore} / 100
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Evaluated strictly from retrieved context
              </p>
            </div>
          </div>

          {/* Detailed Per-Question Results */}
          <section className="rounded-2xl bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-sky-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Question-by-Question Breakdown
              </h2>
            </div>

            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {results.map((r, idx) => (
                <div key={r.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {idx + 1}. {r.question}
                    </p>
                    <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          r.retrievalHit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {r.retrievalHit ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        Retrieval {r.retrievalHit ? 'Hit' : 'Miss'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                      <span
                        className={`font-semibold ${
                          r.isAccurate
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        Accuracy: {r.accuracyScore}/100
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                      <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Expected Answer
                      </p>
                      <p className="text-slate-800 dark:text-slate-200">{r.expectedAnswer}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                      <p className="font-medium text-slate-500 dark:text-slate-400 mb-1">
                        RAG Generated Answer
                      </p>
                      <p className="text-slate-800 dark:text-slate-200">{r.generatedAnswer}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Grader: {r.reason}</span>
                    {r.topSources[0] && (
                      <span className="font-mono tabular-nums">
                        Top chunk: {r.topSources[0].fileName} · p. {r.topSources[0].pageNumber} (
                        {(r.topSources[0].score * 100).toFixed(0)}%)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
