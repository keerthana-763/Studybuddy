import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { saveQuizAttempt } from '../rag/db';
import { selectStudyChunks } from '../rag/pipeline';
import type {
  QuizAttempt,
  QuizDifficulty,
  QuizQuestion,
  QuizTopicBreakdown,
  SubjectDoc,
} from '../rag/types';
import { MarkdownMath } from './MarkdownMath';

interface QuizViewProps {
  subjects: SubjectDoc[];
  onGoToLibrary: () => void;
  onAttemptSaved: () => Promise<void>;
  initialTopic?: string;
  onClearInitialTopic?: () => void;
}

interface AnswerState {
  submitted: boolean;
  userAnswer: string;
  isCorrect: boolean;
  feedback?: string;
  grading?: boolean;
}

export function QuizView({
  subjects,
  onGoToLibrary,
  onAttemptSaved,
  initialTopic,
  onClearInitialTopic,
}: QuizViewProps) {
  const [subjectId, setSubjectId] = useState<string>('all');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('medium');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [attemptSaved, setAttemptSaved] = useState(false);

  useEffect(() => {
    if (initialTopic) {
      setTopic(initialTopic);
      onClearInitialTopic?.();
    }
  }, [initialTopic, onClearInitialTopic]);

  const handleGenerateQuiz = async () => {
    if (subjects.length === 0 || generating) return;
    setGenerating(true);
    setError(null);
    setQuestions([]);
    setAnswers({});
    setExpandedSources({});
    setAttemptSaved(false);

    try {
      const chunks = await selectStudyChunks(subjectId, topic.trim() || undefined, 7);
      if (chunks.length === 0) {
        throw new Error('No chunks found for the selected subject.');
      }

      const res = await fetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chunks: chunks.map((c) => ({
            id: c.id,
            fileName: c.fileName,
            pageNumber: c.pageNumber,
            text: c.text,
          })),
          count,
          difficulty,
          topic: topic.trim(),
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to generate quiz.');
      }

      const data = (await res.json()) as {
        questions: {
          type: 'mcq' | 'short_answer';
          question: string;
          options: string[];
          correctAnswer: string;
          explanation: string;
          topicTag: string;
          sourceIndex: number;
        }[];
      };

      const built: QuizQuestion[] = (data.questions || []).map((q, idx) => {
        const chunkIdx = Math.min(
          chunks.length - 1,
          Math.max(0, (q.sourceIndex || 1) - 1)
        );
        const src = chunks[chunkIdx];
        return {
          id: `q_${Date.now()}_${idx}`,
          type: q.type === 'short_answer' ? 'short_answer' : 'mcq',
          question: q.question,
          options: Array.isArray(q.options) ? q.options : [],
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          topicTag: q.topicTag || 'General',
          sourceFileName: src.fileName,
          sourcePageNumber: src.pageNumber,
          sourceText: src.text,
        };
      });

      if (built.length === 0) {
        throw new Error('No questions were returned. Try broadening your topic.');
      }

      setQuestions(built);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const checkAndPersistAttempt = async (
    nextAnswers: Record<string, AnswerState>,
    qs: QuizQuestion[]
  ) => {
    if (attemptSaved || qs.length === 0) return;
    const allSubmitted = qs.every((q) => nextAnswers[q.id]?.submitted);
    if (!allSubmitted) return;

    const correctCount = qs.filter((q) => nextAnswers[q.id]?.isCorrect).length;
    const topicMap = new Map<string, { correct: number; total: number }>();

    for (const q of qs) {
      const tag = q.topicTag || 'General';
      const entry = topicMap.get(tag) || { correct: 0, total: 0 };
      entry.total += 1;
      if (nextAnswers[q.id]?.isCorrect) entry.correct += 1;
      topicMap.set(tag, entry);
    }

    const topicBreakdown: QuizTopicBreakdown[] = Array.from(topicMap.entries()).map(
      ([t, stats]) => ({
        topic: t,
        correct: stats.correct,
        total: stats.total,
      })
    );

    const subjObj = subjects.find((s) => s.id === subjectId);
    const attempt: QuizAttempt = {
      id: `quiz_${Date.now()}`,
      subjectId,
      subjectName: subjectId === 'all' ? 'All Subjects' : subjObj?.name || 'Subject',
      topicFilter: topic.trim() || 'General',
      difficulty,
      correctCount,
      totalCount: qs.length,
      percentage: Math.round((correctCount / qs.length) * 100),
      topicBreakdown,
      createdAt: Date.now(),
    };

    await saveQuizAttempt(attempt);
    setAttemptSaved(true);
    await onAttemptSaved();
  };

  const handleSelectMcq = (q: QuizQuestion, option: string) => {
    if (answers[q.id]?.submitted) return;
    const isCorrect =
      option.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();

    const nextAnswers: Record<string, AnswerState> = {
      ...answers,
      [q.id]: {
        submitted: true,
        userAnswer: option,
        isCorrect,
      },
    };
    setAnswers(nextAnswers);
    void checkAndPersistAttempt(nextAnswers, questions);
  };

  const handleSubmitShortAnswer = async (q: QuizQuestion) => {
    const draft = answers[q.id]?.userAnswer?.trim() || '';
    if (!draft || answers[q.id]?.submitted || answers[q.id]?.grading) return;

    setAnswers((prev) => ({
      ...prev,
      [q.id]: { ...prev[q.id], userAnswer: draft, submitted: false, isCorrect: false, grading: true },
    }));

    try {
      const res = await fetch('/api/quiz/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q.question,
          expectedAnswer: q.correctAnswer,
          studentAnswer: draft,
          sourceText: q.sourceText,
        }),
      });

      const data = (await res.json()) as { isCorrect?: boolean; feedback?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Grading failed');

      setAnswers((prev) => {
        const nextAnswers: Record<string, AnswerState> = {
          ...prev,
          [q.id]: {
            submitted: true,
            userAnswer: draft,
            isCorrect: Boolean(data.isCorrect),
            feedback: data.feedback || '',
            grading: false,
          },
        };
        void checkAndPersistAttempt(nextAnswers, questions);
        return nextAnswers;
      });
    } catch (err) {
      setAnswers((prev) => ({
        ...prev,
        [q.id]: {
          submitted: false,
          userAnswer: draft,
          isCorrect: false,
          grading: false,
          feedback: err instanceof Error ? err.message : 'Grading failed',
        },
      }));
    }
  };

  if (subjects.length === 0) {
    return (
      <div className="rounded-2xl p-10 text-center bg-white/75 dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 max-w-2xl mx-auto mt-8">
        <BookOpen className="w-9 h-9 text-sky-500 mx-auto mb-3" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Upload study material to generate quizzes
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Questions, answer keys, and explanations are created directly from your uploaded chunks.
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

  const submittedCount = questions.filter((q) => answers[q.id]?.submitted).length;
  const correctCount = questions.filter((q) => answers[q.id]?.isCorrect).length;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Adaptive Quiz Mode
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate mixed MCQs and short-answer questions grounded in your notes, with source chunk citations.
        </p>
      </header>

      {/* Quiz Configuration Panel */}
      <section className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Subject
            </label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">All Subjects ({subjects.length})</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Topic Focus (optional)
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Glycolysis, ATP synthase"
              className="w-full px-3 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Questions
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              {[5, 7, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`py-1.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                    count === n
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Difficulty
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              {(['easy', 'medium', 'hard'] as QuizDifficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  className={`py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                    difficulty === d
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Includes multiple-choice and short-answer questions
          </p>
          <button
            type="button"
            onClick={() => void handleGenerateQuiz()}
            disabled={generating}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Quiz...</span>
              </>
            ) : (
              <>
                <ClipboardCheck className="w-4 h-4" />
                <span>Generate Quiz</span>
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

      {/* Score Summary Banner once all questions are answered */}
      {questions.length > 0 && submittedCount === questions.length && (
        <div className="rounded-2xl p-5 bg-sky-500/10 border border-sky-500/30 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              Quiz Complete: {correctCount} / {questions.length} (
              {Math.round((correctCount / questions.length) * 100)}%)
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Saved to your Progress dashboard and daily study streak.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleGenerateQuiz()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>New Quiz</span>
          </button>
        </div>
      )}

      {/* Questions List */}
      {generating ? (
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {questions.map((q, idx) => {
            const ans = answers[q.id];
            const isSourceOpen = Boolean(expandedSources[q.id]);

            return (
              <article
                key={q.id}
                className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Question {idx + 1} of {questions.length} ·{' '}
                      {q.type === 'mcq' ? 'Multiple Choice' : 'Short Answer'} · {q.topicTag}
                    </p>
                    <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      <MarkdownMath content={q.question} />
                    </div>
                  </div>
                </div>

                {q.type === 'mcq' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt) => {
                      const isChosen = ans?.userAnswer === opt;
                      const isRightOption =
                        opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();

                      let btnStyle =
                        'border-slate-200 dark:border-slate-700/80 bg-white/60 dark:bg-slate-950/40 hover:border-sky-500/60 text-slate-800 dark:text-slate-200';

                      if (ans?.submitted) {
                        if (isRightOption) {
                          btnStyle =
                            'border-emerald-500 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200';
                        } else if (isChosen) {
                          btnStyle =
                            'border-rose-500 bg-rose-500/12 text-rose-800 dark:text-rose-200';
                        } else {
                          btnStyle =
                            'border-slate-200 dark:border-slate-800 opacity-60 text-slate-500';
                        }
                      }

                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={Boolean(ans?.submitted)}
                          onClick={() => handleSelectMcq(q, opt)}
                          className={`text-left px-4 py-3 rounded-xl border text-sm transition-colors ${btnStyle}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <textarea
                      rows={3}
                      disabled={Boolean(ans?.submitted || ans?.grading)}
                      value={ans?.userAnswer || ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: {
                            submitted: false,
                            isCorrect: false,
                            userAnswer: e.target.value,
                          },
                        }))
                      }
                      placeholder="Write your concise answer grounded in your notes..."
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-75"
                    />
                    {!ans?.submitted && (
                      <button
                        type="button"
                        disabled={!ans?.userAnswer?.trim() || ans?.grading}
                        onClick={() => void handleSubmitShortAnswer(q)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40"
                      >
                        {ans?.grading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Checking answer...</span>
                          </>
                        ) : (
                          <span>Check Answer</span>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Grounded Explanation + Source Chunk after Answering */}
                {ans?.submitted && (
                  <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {ans.isCorrect ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" />
                          Correct
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                          <XCircle className="w-4 h-4" />
                          Needs review
                        </span>
                      )}
                    </div>

                    <div className="text-sm text-slate-700 dark:text-slate-300 space-y-1.5">
                      <p>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Correct Answer:{' '}
                        </span>
                        {q.correctAnswer}
                      </p>
                      <p>{q.explanation}</p>
                      {ans.feedback && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Grader note: {ans.feedback}
                        </p>
                      )}
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSources((prev) => ({ ...prev, [q.id]: !isSourceOpen }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-sky-600 dark:text-sky-400 hover:underline tabular-nums"
                      >
                        {isSourceOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>
                          Source chunk: {q.sourceFileName} · p. {q.sourcePageNumber}
                        </span>
                      </button>

                      {isSourceOpen && (
                        <p className="mt-2 p-3.5 rounded-xl text-xs leading-relaxed bg-slate-100/80 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                          {q.sourceText}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
