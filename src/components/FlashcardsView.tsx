import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  deleteFlashcard,
  getAllFlashcards,
  saveFlashcards,
  updateFlashcardStatus,
} from '../rag/db';
import { selectStudyChunks } from '../rag/pipeline';
import type { Flashcard, SubjectDoc } from '../rag/types';
import { MarkdownMath } from './MarkdownMath';

interface FlashcardsViewProps {
  subjects: SubjectDoc[];
  onGoToLibrary: () => void;
  onCardReviewed: () => Promise<void>;
}

export function FlashcardsView({
  subjects,
  onGoToLibrary,
  onCardReviewed,
}: FlashcardsViewProps) {
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subjectId, setSubjectId] = useState<string>('all');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(8);

  const [filter, setFilter] = useState<'all' | 'review' | 'mastered'>('all');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    getAllFlashcards()
      .then((loaded) => setCards(loaded))
      .finally(() => setLoading(false));
  }, []);

  const filteredCards = cards.filter((c) => {
    if (filter === 'review') return c.status !== 'mastered';
    if (filter === 'mastered') return c.status === 'mastered';
    return true;
  });

  useEffect(() => {
    if (currentIdx >= filteredCards.length && filteredCards.length > 0) {
      setCurrentIdx(0);
      setFlipped(false);
    }
  }, [filteredCards.length, currentIdx]);

  const activeCard = filteredCards[currentIdx];

  const handleGenerate = async () => {
    if (subjects.length === 0 || generating) return;
    setGenerating(true);
    setError(null);

    try {
      const chunks = await selectStudyChunks(subjectId, topic.trim() || undefined, 7);
      if (chunks.length === 0) {
        throw new Error('No chunks found in the selected subject.');
      }

      const res = await fetch('/api/flashcards', {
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
          topic: topic.trim(),
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to generate flashcards.');
      }

      const data = (await res.json()) as {
        cards: { front: string; back: string; topicTag: string; sourceIndex: number }[];
      };

      const newCards: Flashcard[] = (data.cards || []).map((raw, idx) => {
        const src = chunks[Math.min(chunks.length - 1, Math.max(0, (raw.sourceIndex || 1) - 1))];
        return {
          id: `fc_${Date.now()}_${idx}`,
          subjectId: src.subjectId,
          fileName: src.fileName,
          pageNumber: src.pageNumber,
          front: raw.front,
          back: raw.back,
          topicTag: raw.topicTag || 'Concept',
          sourceText: src.text,
          status: 'new',
          reviewCount: 0,
          createdAt: Date.now() + idx,
        };
      });

      await saveFlashcards(newCards);
      const updated = await getAllFlashcards();
      setCards(updated);
      setFilter('all');
      setCurrentIdx(0);
      setFlipped(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Flashcard generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleReviewChoice = async (status: 'mastered' | 'learning') => {
    if (!activeCard) return;
    await updateFlashcardStatus(activeCard.id, status);
    const updated = await getAllFlashcards();
    setCards(updated);
    setFlipped(false);
    await onCardReviewed();
    if (currentIdx + 1 < filteredCards.length) {
      setCurrentIdx((i) => i + 1);
    } else {
      setCurrentIdx(0);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    await deleteFlashcard(cardId);
    const updated = await getAllFlashcards();
    setCards(updated);
    setFlipped(false);
  };

  if (subjects.length === 0 && cards.length === 0) {
    return (
      <div className="rounded-2xl p-10 text-center bg-white/75 dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 max-w-2xl mx-auto mt-8">
        <BookOpen className="w-9 h-9 text-sky-500 mx-auto mb-3" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Upload study material for flashcards
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Once your PDFs or notes are indexed, StudyBuddy auto-generates active-recall flashcards from your chunks.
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

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Active Recall Flashcards
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Auto-generated flip cards grounded in your notes. Mark cards to track mastery.
        </p>
      </header>

      {/* Generator Bar */}
      <section className="rounded-2xl p-5 bg-white/80 dark:bg-slate-900/65 backdrop-blur-md border border-slate-200 dark:border-slate-800/80">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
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
              Topic (optional)
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Fermentation, Entropy"
              className="w-full px-3 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Cards to Generate
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl text-sm bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value={6}>6 cards</option>
              <option value={8}>8 cards</option>
              <option value={12}>12 cards</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating || subjects.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Creating Deck...</span>
              </>
            ) : (
              <>
                <Layers className="w-4 h-4" />
                <span>Generate Flashcards</span>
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

      {/* Filter Tabs & Stats */}
      {!loading && cards.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {(
              [
                { id: 'all', label: `All (${cards.length})` },
                {
                  id: 'review',
                  label: `Review Again (${cards.filter((c) => c.status !== 'mastered').length})`,
                },
                {
                  id: 'mastered',
                  label: `Mastered (${cards.filter((c) => c.status === 'mastered').length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setCurrentIdx(0);
                  setFlipped(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${
                  filter === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredCards.length > 0 && (
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Card {currentIdx + 1} of {filteredCards.length}
            </p>
          )}
        </div>
      )}

      {/* Flip Card Stage */}
      {loading ? (
        <div className="h-72 max-w-2xl mx-auto rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : filteredCards.length === 0 ? (
        <div className="rounded-2xl p-10 text-center bg-white/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800/80">
          <Layers className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {cards.length === 0 ? 'No flashcards generated yet' : 'No cards in this filter'}
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {cards.length === 0
              ? 'Choose a subject above and click Generate Flashcards to start studying.'
              : 'Switch tabs above or generate a fresh set of cards.'}
          </p>
        </div>
      ) : (
        activeCard && (
          <div className="max-w-2xl mx-auto space-y-5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setFlipped((f) => !f)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  setFlipped((f) => !f);
                }
              }}
              aria-label="Flip flashcard"
              className="perspective-1200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-2xl"
            >
              <div
                className={`relative min-h-[290px] w-full preserve-3d transition-transform duration-500 ${
                  flipped ? 'rotate-y-180' : ''
                }`}
              >
                {/* Front Face */}
                <div className="absolute inset-0 backface-hidden rounded-2xl p-7 bg-white/90 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      Prompt · {activeCard.topicTag} ·{' '}
                      {activeCard.status === 'mastered'
                        ? 'Mastered'
                        : activeCard.status === 'learning'
                          ? 'Reviewing'
                          : 'New'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteCard(activeCard.id);
                      }}
                      aria-label="Delete flashcard"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="my-auto py-4 text-center">
                    <div className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
                      <MarkdownMath content={activeCard.front} className="text-center text-lg" />
                    </div>
                  </div>

                  <p className="text-xs text-center text-slate-400 dark:text-slate-500">
                    Click card or press Space to reveal answer
                  </p>
                </div>

                {/* Back Face */}
                <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl p-7 bg-slate-50 dark:bg-slate-900/95 backdrop-blur-md border border-sky-500/40 flex flex-col justify-between overflow-y-auto">
                  <div className="flex items-center justify-between text-xs text-sky-600 dark:text-sky-400 font-medium">
                    <span>Answer · {activeCard.topicTag}</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeCard.fileName} · p. {activeCard.pageNumber}
                    </span>
                  </div>

                  <div className="my-auto py-4">
                    <MarkdownMath content={activeCard.back} />
                  </div>

                  <p className="text-xs text-center text-slate-400 dark:text-slate-500">
                    Click to flip back
                  </p>
                </div>
              </div>
            </div>

            {/* Navigation & Self-Grading Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFlipped(false);
                    setCurrentIdx((i) => (i - 1 + filteredCards.length) % filteredCards.length);
                  }}
                  aria-label="Previous card"
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFlipped(false);
                    setCurrentIdx((i) => (i + 1) % filteredCards.length);
                  }}
                  aria-label="Next card"
                  className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleReviewChoice('learning')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Review again</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleReviewChoice('mastered')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <Check className="w-4 h-4" />
                  <span>I knew it</span>
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
