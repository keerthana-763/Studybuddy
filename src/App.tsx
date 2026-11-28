import { useCallback, useEffect, useState } from 'react';
import { Menu, Moon, Sun } from 'lucide-react';
import { ChatView } from './components/ChatView';
import { EvaluationView } from './components/EvaluationView';
import { FlashcardsView } from './components/FlashcardsView';
import { HowItWorksView } from './components/HowItWorksView';
import { LibraryView } from './components/LibraryView';
import { ProgressView } from './components/ProgressView';
import { QuizView } from './components/QuizView';
import { Sidebar } from './components/Sidebar';
import {
  deleteSubjectAndChunks,
  getAllFlashcards,
  getAllQuizAttempts,
  getAllSubjects,
  getStudyStreakData,
} from './rag/db';
import type { Flashcard, NavTab, QuizAttempt, SubjectDoc } from './rag/types';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('studybuddy_theme') : null;
    return saved ? saved === 'dark' : true;
  });

  const [subjects, setSubjects] = useState<SubjectDoc[]>([]);
  const [selectedChatSubjectId, setSelectedChatSubjectId] = useState<string>('all');
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [streakDays, setStreakDays] = useState<number>(0);
  const [activeDates, setActiveDates] = useState<string[]>([]);

  const [pendingQuizTopic, setPendingQuizTopic] = useState<string>('');
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string>('');

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('studybuddy_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('studybuddy_theme', 'light');
    }
  }, [isDark]);

  const refreshLibrary = useCallback(async () => {
    const list = await getAllSubjects();
    setSubjects(list);
    setSelectedChatSubjectId((prev) =>
      prev !== 'all' && !list.some((s) => s.id === prev) ? 'all' : prev
    );
  }, []);

  const refreshProgress = useCallback(async () => {
    const [attempts, cards, streak] = await Promise.all([
      getAllQuizAttempts(),
      getAllFlashcards(),
      getStudyStreakData(),
    ]);
    setQuizAttempts(attempts);
    setFlashcards(cards);
    setStreakDays(streak.streakDays);
    setActiveDates(streak.activeDates);
  }, []);

  useEffect(() => {
    void refreshLibrary();
    void refreshProgress();
  }, [refreshLibrary, refreshProgress]);

  const handleDeleteSubject = async (subjectId: string) => {
    await deleteSubjectAndChunks(subjectId);
    await Promise.all([refreshLibrary(), refreshProgress()]);
  };

  const totalChunks = subjects.reduce((sum, s) => sum + s.chunkCount, 0);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 relative overflow-x-hidden">
      {/* Subtle ambient background gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-sky-500/8 dark:bg-sky-500/10 blur-3xl" />
        <div className="absolute -bottom-40 left-1/4 w-[460px] h-[460px] rounded-full bg-cyan-500/6 dark:bg-cyan-500/8 blur-3xl" />
      </div>

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        subjectCount={subjects.length}
        chunkCount={totalChunks}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Mobile Header Bar */}
        <header className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
              StudyBuddy
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto">
          {activeTab === 'library' && (
            <LibraryView
              subjects={subjects}
              onRefreshLibrary={refreshLibrary}
              onDeleteSubject={handleDeleteSubject}
              onOpenChatForSubject={(id) => {
                setSelectedChatSubjectId(id);
                setActiveTab('chat');
              }}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              subjects={subjects}
              selectedSubjectId={selectedChatSubjectId}
              onSelectSubjectId={setSelectedChatSubjectId}
              onGoToLibrary={() => setActiveTab('library')}
              initialPrompt={pendingChatPrompt}
              onClearInitialPrompt={() => setPendingChatPrompt('')}
            />
          )}

          {activeTab === 'quiz' && (
            <QuizView
              subjects={subjects}
              onGoToLibrary={() => setActiveTab('library')}
              onAttemptSaved={refreshProgress}
              initialTopic={pendingQuizTopic}
              onClearInitialTopic={() => setPendingQuizTopic('')}
            />
          )}

          {activeTab === 'flashcards' && (
            <FlashcardsView
              subjects={subjects}
              onGoToLibrary={() => setActiveTab('library')}
              onCardReviewed={refreshProgress}
            />
          )}

          {activeTab === 'progress' && (
            <ProgressView
              attempts={quizAttempts}
              flashcards={flashcards}
              streakDays={streakDays}
              activeDates={activeDates}
              onPracticeTopicInQuiz={(topic) => {
                setPendingQuizTopic(topic);
                setActiveTab('quiz');
              }}
              onReviewTopicInChat={(topic) => {
                setPendingChatPrompt(`Explain ${topic} clearly using my notes and give an example.`);
                setActiveTab('chat');
              }}
            />
          )}

          {activeTab === 'evaluation' && (
            <EvaluationView
              subjects={subjects}
              onGoToLibrary={() => setActiveTab('library')}
            />
          )}

          {activeTab === 'how-it-works' && <HowItWorksView />}
        </main>
      </div>
    </div>
  );
}
