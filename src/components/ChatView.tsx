import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  FileText,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearChatMessages,
  getAllChatMessages,
  recordStudyActivityToday,
  saveChatMessage,
} from '../rag/db';
import { retrieveRelevantChunks } from '../rag/pipeline';
import type {
  ChatActionMode,
  ChatMessage,
  SourceCitation,
  SubjectDoc,
} from '../rag/types';
import { MarkdownMath } from './MarkdownMath';

interface ChatViewProps {
  subjects: SubjectDoc[];
  selectedSubjectId: string;
  onSelectSubjectId: (id: string) => void;
  onGoToLibrary: () => void;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
}

const QUICK_ACTIONS: { id: ChatActionMode; label: string; defaultQuery?: string }[] = [
  { id: 'explain_simply', label: 'Explain simply' },
  { id: 'give_example', label: 'Give an example' },
  {
    id: 'summarize_chapter',
    label: 'Summarize chapter',
    defaultQuery: 'Summarize the main concepts, key definitions, and takeaways in these notes.',
  },
  { id: 'exam_5', label: 'Make exam answer (5 marks)' },
  { id: 'exam_10', label: 'Make exam answer (10 marks)' },
];

function createMsgId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ChatView({
  subjects,
  selectedSubjectId,
  onSelectSubjectId,
  onGoToLibrary,
  initialPrompt,
  onClearInitialPrompt,
}: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [activeMode, setActiveMode] = useState<ChatActionMode>('default');
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeCitation, setActiveCitation] = useState<SourceCitation | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    getAllChatMessages()
      .then((hist) => {
        if (active) setMessages(hist);
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setInput(initialPrompt);
      onClearInitialPrompt?.();
      inputRef.current?.focus();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  const sendQuestion = async (questionText: string, modeOverride?: ChatActionMode) => {
    const trimmed = questionText.trim();
    if (!trimmed || isStreaming || subjects.length === 0) return;

    const modeToUse = modeOverride ?? activeMode;

    const userMsg: ChatMessage = {
      id: createMsgId(),
      role: 'user',
      content: trimmed,
      actionMode: modeToUse,
      subjectScopeId: selectedSubjectId,
      createdAt: Date.now(),
    };

    const assistantId = createMsgId();
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      citations: [],
      actionMode: modeToUse,
      subjectScopeId: selectedSubjectId,
      createdAt: Date.now() + 1,
    };

    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    setInput('');
    setIsStreaming(true);

    try {
      await saveChatMessage(userMsg);

      // RAG Step 3: Embed query & retrieve top 5 chunks by cosine similarity in browser
      const retrieved = await retrieveRelevantChunks(trimmed, selectedSubjectId, 5);

      const citations: SourceCitation[] = retrieved.map((chunk, idx) => ({
        sourceNumber: idx + 1,
        chunkId: chunk.id,
        fileName: chunk.fileName,
        pageNumber: chunk.pageNumber,
        score: chunk.score,
        text: chunk.text,
      }));

      // Update assistant placeholder with citations right away
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, citations } : m))
      );

      // RAG Step 4: Send ONLY the retrieved chunks + question to Gemini Flash streaming endpoint
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          actionMode: modeToUse,
          chunks: retrieved.map((c) => ({
            id: c.id,
            fileName: c.fileName,
            pageNumber: c.pageNumber,
            text: c.text,
            score: c.score,
          })),
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Chat request failed (HTTP ${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          const payload = JSON.parse(jsonStr) as {
            text?: string;
            done?: boolean;
            error?: string;
          };

          if (payload.error) {
            throw new Error(payload.error);
          }
          if (payload.text) {
            accumulated += payload.text;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m))
            );
          }
        }
      }

      const finalAssistant: ChatMessage = {
        ...placeholderAssistant,
        content: accumulated || "I couldn't find this in your notes.",
        citations,
      };
      await saveChatMessage(finalAssistant);
      await recordStudyActivityToday();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Something went wrong.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: errMsg,
                isError: true,
              }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleQuickAction = (action: {
    id: ChatActionMode;
    label: string;
    defaultQuery?: string;
  }) => {
    if (isStreaming) return;

    if (input.trim()) {
      void sendQuestion(input, action.id);
      return;
    }

    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUserMessage) {
      void sendQuestion(lastUserMessage.content, action.id);
      return;
    }

    if (action.defaultQuery) {
      void sendQuestion(action.defaultQuery, action.id);
      return;
    }

    setActiveMode((prev) => (prev === action.id ? 'default' : action.id));
    inputRef.current?.focus();
  };

  const handleClearChat = async () => {
    await clearChatMessages();
    setMessages([]);
    setActiveCitation(null);
  };

  if (subjects.length === 0) {
    return (
      <div className="rounded-2xl p-10 text-center bg-white/75 dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 max-w-2xl mx-auto mt-8">
        <BookOpen className="w-9 h-9 text-sky-500 mx-auto mb-3" />
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Upload notes before chatting
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          StudyBuddy answers strictly from your uploaded material. Head to the Library to upload a PDF, text file, or sample notes.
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
    <div className="flex flex-col h-[calc(100vh-7.5rem)] lg:h-[calc(100vh-4rem)] max-h-[920px]">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800/80">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Grounded Note Chat
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Top 5 chunks retrieved via cosine similarity · Answers cite file &amp; page
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="chat-subject-scope" className="sr-only">
            Select subject scope
          </label>
          <select
            id="chat-subject-scope"
            value={selectedSubjectId}
            onChange={(e) => onSelectSubjectId(e.target.value)}
            className="px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 max-w-[240px]"
          >
            <option value="all">All Subjects ({subjects.length})</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearChat()}
              disabled={isStreaming}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Messages Viewport */}
      <div className="flex-1 overflow-y-auto py-5 space-y-6 pr-1">
        {loadingHistory ? (
          <div className="space-y-4">
            <div className="h-16 w-2/3 rounded-2xl bg-slate-200/70 dark:bg-slate-800/50 animate-pulse ml-auto" />
            <div className="h-28 w-4/5 rounded-2xl bg-slate-200/70 dark:bg-slate-800/50 animate-pulse" />
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-3">
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Ask a question about your notes
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md">
              Only the top 5 matching excerpts from your library are sent to Gemini. If an answer isn’t in your notes, StudyBuddy tells you honestly.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {msg.role === 'user' ? (
                <div className="max-w-2xl rounded-2xl rounded-br-sm px-4 py-3 bg-sky-600 text-white text-sm leading-relaxed">
                  {msg.actionMode && msg.actionMode !== 'default' && (
                    <p className="text-[11px] text-sky-100/80 mb-1 font-medium">
                      Mode: {QUICK_ACTIONS.find((a) => a.id === msg.actionMode)?.label}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                </div>
              ) : (
                <div
                  className={`max-w-3xl w-full rounded-2xl p-5 backdrop-blur-md border ${
                    msg.isError
                      ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70'
                      : 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800/80'
                  }`}
                >
                  {msg.isError ? (
                    <div className="flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{msg.content}</span>
                    </div>
                  ) : msg.content ? (
                    <MarkdownMath content={msg.content} />
                  ) : (
                    <div className="space-y-2.5">
                      <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                      <div className="h-3.5 w-1/2 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                    </div>
                  )}

                  {/* Clickable Source Citations */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                        Retrieved sources (click to inspect chunk)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.citations.map((cit) => (
                          <button
                            key={`${msg.id}_${cit.chunkId}`}
                            type="button"
                            onClick={() => setActiveCitation(cit)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-100 hover:bg-sky-500/15 dark:bg-slate-800/80 dark:hover:bg-sky-500/20 text-slate-700 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-300 border border-slate-200 dark:border-slate-700/80 transition-colors tabular-nums"
                          >
                            <FileText className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[180px]">
                              [Source {cit.sourceNumber}] {cit.fileName} · p. {cit.pageNumber}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500">
                              ({(cit.score * 100).toFixed(0)}%)
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick-Action Chips & Composer */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {QUICK_ACTIONS.map((action) => {
            const selected = activeMode === action.id;
            return (
              <button
                key={action.id}
                type="button"
                disabled={isStreaming}
                onClick={() => handleQuickAction(action)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  selected
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white/80 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-400'
                }`}
              >
                {action.label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="flex items-end gap-2.5 rounded-2xl p-2 bg-white/85 dark:bg-slate-900/80 backdrop-blur-md border border-slate-300 dark:border-slate-700/80 focus-within:ring-2 focus-within:ring-sky-500"
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendQuestion(input);
              }
            }}
            placeholder={
              activeMode === 'default'
                ? 'Ask anything covered in your uploaded notes...'
                : `Enter topic for "${QUICK_ACTIONS.find((a) => a.id === activeMode)?.label}"...`
            }
            className="flex-1 resize-none bg-transparent px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none max-h-36"
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming}
            aria-label="Send question"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-40 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>

      {/* Source Citation Modal / Drawer */}
      {activeCitation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setActiveCitation(null)}
        >
          <div
            className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Source {activeCitation.sourceNumber} · {activeCitation.fileName}
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  Page {activeCitation.pageNumber} · Cosine Similarity {(activeCitation.score * 100).toFixed(1)}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCitation(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[60vh] overflow-y-auto">
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {activeCitation.text}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
