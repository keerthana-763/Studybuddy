import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  Layers,
  MessageSquareText,
} from 'lucide-react';
import type { Flashcard, QuizAttempt } from '../rag/types';

interface ProgressViewProps {
  attempts: QuizAttempt[];
  flashcards: Flashcard[];
  streakDays: number;
  activeDates: string[];
  onPracticeTopicInQuiz: (topic: string) => void;
  onReviewTopicInChat: (topic: string) => void;
}

interface TopicAggregate {
  topic: string;
  correct: number;
  total: number;
  accuracy: number;
}

export function ProgressView({
  attempts,
  flashcards,
  streakDays,
  activeDates,
  onPracticeTopicInQuiz,
  onReviewTopicInChat,
}: ProgressViewProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const avgScore = useMemo(() => {
    if (attempts.length === 0) return 0;
    const sum = attempts.reduce((acc, a) => acc + a.percentage, 0);
    return Math.round(sum / attempts.length);
  }, [attempts]);

  const masteredCards = useMemo(
    () => flashcards.filter((c) => c.status === 'mastered').length,
    [flashcards]
  );

  const topicAggregates: TopicAggregate[] = useMemo(() => {
    const map = new Map<string, { correct: number; total: number }>();
    for (const attempt of attempts) {
      for (const tb of attempt.topicBreakdown || []) {
        const key = tb.topic.trim() || 'General';
        const cur = map.get(key) || { correct: 0, total: 0 };
        cur.correct += tb.correct;
        cur.total += tb.total;
        map.set(key, cur);
      }
    }
    return Array.from(map.entries())
      .map(([topic, val]) => ({
        topic,
        correct: val.correct,
        total: val.total,
        accuracy: val.total > 0 ? Math.round((val.correct / val.total) * 100) : 0,
      }))
      .sort((a, b) => a.accuracy - b.accuracy);
  }, [attempts]);

  const weakTopics = useMemo(
    () => topicAggregates.filter((t) => t.accuracy < 75),
    [topicAggregates]
  );

  const last14Days = useMemo(() => {
    const set = new Set(activeDates);
    const days: { key: string; label: string; active: boolean }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${day}`;
      days.push({
        key,
        label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        active: set.has(key),
      });
    }
    return days;
  }, [activeDates]);

  // SVG Line Chart geometry
  const chartWidth = 640;
  const chartHeight = 220;
  const padX = 42;
  const padY = 24;
  const plotW = chartWidth - padX * 2;
  const plotH = chartHeight - padY * 2;

  const chartPoints = useMemo(() => {
    if (attempts.length === 0) return [];
    const recent = attempts.slice(-15);
    return recent.map((a, idx) => {
      const x =
        recent.length === 1
          ? padX + plotW / 2
          : padX + (idx / (recent.length - 1)) * plotW;
      const y = padY + plotH - (a.percentage / 100) * plotH;
      return { x, y, attempt: a };
    });
  }, [attempts, plotW, plotH]);

  const linePath = useMemo(() => {
    if (chartPoints.length === 0) return '';
    return chartPoints
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }, [chartPoints]);

  const areaPath = useMemo(() => {
    if (chartPoints.length < 2) return '';
    const first = chartPoints[0];
    const last = chartPoints[chartPoints.length - 1];
    const baseY = padY + plotH;
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [chartPoints, linePath, plotH]);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Progress Dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Track quiz scores, topic accuracy, weak concepts, and your daily study streak stored in IndexedDB.
        </p>
      </header>

      {/* Top KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Study Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {activeDates.length} total active {activeDates.length === 1 ? 'day' : 'days'}
          </p>
        </div>

        <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Average Quiz Score</span>
            <BarChart3 className="w-4 h-4 text-sky-500" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {attempts.length > 0 ? `${avgScore}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Across {attempts.length} completed {attempts.length === 1 ? 'quiz' : 'quizzes'}
          </p>
        </div>

        <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Flashcards Mastered</span>
            <Layers className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {masteredCards} / {flashcards.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {flashcards.length > 0
              ? `${Math.round((masteredCards / flashcards.length) * 100)}% deck mastery`
              : 'No flashcards created yet'}
          </p>
        </div>

        <div className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Weak Topics Flagged</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {weakTopics.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Topics below 75% quiz accuracy
          </p>
        </div>
      </section>

      {/* 14-day Study Consistency Bar */}
      <section className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            14-Day Study Activity
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Chat, Quiz, or Flashcards count toward daily streak
          </span>
        </div>
        <div className="grid grid-cols-7 sm:grid-cols-14 gap-2">
          {last14Days.map((day) => (
            <div
              key={day.key}
              title={`${day.label}: ${day.active ? 'Active' : 'No activity'}`}
              className="flex flex-col items-center gap-1"
            >
              <div
                className={`w-full h-8 rounded-lg border transition-colors ${
                  day.active
                    ? 'bg-sky-500 border-sky-400/60'
                    : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800'
                }`}
              />
              <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums truncate max-w-full">
                {day.key.slice(8)}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Quiz Score Over Time Line Chart */}
        <section className="lg:col-span-2 rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Quiz Score Over Time
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recent quiz percentage trajectory
              </p>
            </div>
            {hoveredIdx !== null && chartPoints[hoveredIdx] && (
              <div className="text-right text-xs font-mono tabular-nums">
                <span className="font-semibold text-sky-600 dark:text-sky-400">
                  {chartPoints[hoveredIdx].attempt.percentage}%
                </span>
                <span className="text-slate-500 dark:text-slate-400 ml-2">
                  ({chartPoints[hoveredIdx].attempt.correctCount}/
                  {chartPoints[hoveredIdx].attempt.totalCount})
                </span>
              </div>
            )}
          </div>

          {attempts.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
              <ClipboardCheck className="w-7 h-7 text-slate-400 mb-2" />
              <p>Complete a quiz to plot your score progression.</p>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full h-56 overflow-visible"
                role="img"
                aria-label="Quiz score over time chart"
              >
                <defs>
                  <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {[0, 25, 50, 75, 100].map((tick) => {
                  const y = padY + plotH - (tick / 100) * plotH;
                  return (
                    <g key={tick}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={padX + plotW}
                        y2={y}
                        stroke="currentColor"
                        className="text-slate-200 dark:text-slate-800"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padX - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {areaPath && <path d={areaPath} fill="url(#scoreAreaGrad)" />}

                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#0ea5e9"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {chartPoints.map((pt, idx) => (
                  <g key={pt.attempt.id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredIdx === idx ? 6 : 4.5}
                      className="fill-sky-500 stroke-white dark:stroke-slate-900 cursor-pointer transition-all"
                      strokeWidth="2"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                    <text
                      x={pt.x}
                      y={chartHeight - 4}
                      textAnchor="middle"
                      className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                    >
                      #{idx + 1}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </section>

        {/* Weak Topics Action Panel */}
        <section className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 flex flex-col">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Weak Topics
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
            Concepts scoring under 75% accuracy
          </p>

          {topicAggregates.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 py-8">
              <p>Topic strengths and gaps will appear after your first quiz.</p>
            </div>
          ) : weakTopics.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No weak topics right now
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All tested topics are at or above 75% accuracy.
              </p>
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto">
              {weakTopics.map((wt) => (
                <div
                  key={wt.topic}
                  className="pb-3 border-b border-slate-200/70 dark:border-slate-800/80 last:border-0 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {wt.topic}
                    </span>
                    <span className="font-mono text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                      {wt.accuracy}% ({wt.correct}/{wt.total})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPracticeTopicInQuiz(wt.topic)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-sky-500/12 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20"
                    >
                      <ClipboardCheck className="w-3 h-3" />
                      <span>Quiz Topic</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReviewTopicInChat(wt.topic)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <MessageSquareText className="w-3 h-3" />
                      <span>Explain in Chat</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Accuracy per Topic Bar Breakdown */}
      {topicAggregates.length > 0 && (
        <section className="rounded-2xl p-6 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Accuracy by Topic
          </h2>
          <div className="space-y-3.5">
            {topicAggregates.map((item) => {
              const barColor =
                item.accuracy >= 75
                  ? 'bg-emerald-500'
                  : item.accuracy >= 50
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
              return (
                <div key={item.topic} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {item.topic}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.accuracy}% · {item.correct}/{item.total} correct
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${item.accuracy}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
