import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FlaskConical,
  HelpCircle,
  Layers,
  MessageSquareText,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import type { NavTab } from '../rag/types';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  subjectCount: number;
  chunkCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof BookOpen }[] = [
  { id: 'library', label: 'Library', icon: BookOpen },
  { id: 'chat', label: 'Chat', icon: MessageSquareText },
  { id: 'quiz', label: 'Quiz', icon: ClipboardCheck },
  { id: 'flashcards', label: 'Flashcards', icon: Layers },
  { id: 'progress', label: 'Progress', icon: BarChart3 },
  { id: 'evaluation', label: 'Evaluation', icon: FlaskConical },
  { id: 'how-it-works', label: 'How It Works', icon: HelpCircle },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  subjectCount,
  chunkCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleNav = (id: NavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 flex flex-col justify-between bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border-r border-slate-200 dark:border-slate-800/80 transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 pb-6 border-b border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => handleNav('library')}
              className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-md"
            >
              <span className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
                StudyBuddy
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 lg:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <nav className="mt-5 space-y-1" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    isActive
                      ? 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-5 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <p className="font-medium text-slate-700 dark:text-slate-300">Indexed Knowledge</p>
            <p className="tabular-nums">
              {subjectCount} {subjectCount === 1 ? 'subject' : 'subjects'} · {chunkCount} chunks
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
