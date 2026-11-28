export type NavTab =
  | 'library'
  | 'chat'
  | 'quiz'
  | 'flashcards'
  | 'progress'
  | 'evaluation'
  | 'how-it-works';

export interface SubjectDoc {
  id: string;
  name: string;
  fileType: 'pdf' | 'txt' | 'md';
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  createdAt: number;
}

export interface DocumentChunk {
  id: string;
  subjectId: string;
  fileName: string;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  tokenEstimate: number;
  embedding: number[];
}

export interface RetrievedChunk extends DocumentChunk {
  score: number;
}

export interface SourceCitation {
  sourceNumber: number;
  chunkId: string;
  fileName: string;
  pageNumber: number;
  score: number;
  text: string;
}

export type ChatActionMode =
  | 'default'
  | 'explain_simply'
  | 'give_example'
  | 'summarize_chapter'
  | 'exam_5'
  | 'exam_10';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: SourceCitation[];
  actionMode?: ChatActionMode;
  subjectScopeId: string;
  createdAt: number;
  isError?: boolean;
}

export type QuizDifficulty = 'easy' | 'medium' | 'hard';

export interface QuizQuestion {
  id: string;
  type: 'mcq' | 'short_answer';
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  topicTag: string;
  sourceFileName: string;
  sourcePageNumber: number;
  sourceText: string;
}

export interface QuizTopicBreakdown {
  topic: string;
  correct: number;
  total: number;
}

export interface QuizAttempt {
  id: string;
  subjectId: string;
  subjectName: string;
  topicFilter: string;
  difficulty: QuizDifficulty;
  correctCount: number;
  totalCount: number;
  percentage: number;
  topicBreakdown: QuizTopicBreakdown[];
  createdAt: number;
}

export type FlashcardStatus = 'new' | 'learning' | 'mastered';

export interface Flashcard {
  id: string;
  subjectId: string;
  fileName: string;
  pageNumber: number;
  front: string;
  back: string;
  topicTag: string;
  sourceText: string;
  status: FlashcardStatus;
  reviewCount: number;
  createdAt: number;
  lastReviewedAt?: number;
}

export interface EvaluationCase {
  id: string;
  question: string;
  expectedAnswer: string;
}

export interface EvaluationResult {
  id: string;
  question: string;
  expectedAnswer: string;
  generatedAnswer: string;
  retrievalHit: boolean;
  accuracyScore: number;
  isAccurate: boolean;
  reason: string;
  topSources: { fileName: string; pageNumber: number; score: number; text: string }[];
}

export interface IndexingProgress {
  fileName: string;
  stage: 'extracting' | 'chunking' | 'embedding' | 'saving' | 'done';
  percent: number;
  detail: string;
}
