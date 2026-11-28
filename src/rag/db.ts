import type {
  ChatMessage,
  DocumentChunk,
  Flashcard,
  FlashcardStatus,
  QuizAttempt,
  SubjectDoc,
} from './types';

const DB_NAME = 'StudyBuddyRAG_DB';
const DB_VERSION = 1;

const STORES = {
  SUBJECTS: 'subjects',
  CHUNKS: 'chunks',
  QUIZZES: 'quizzes',
  FLASHCARDS: 'flashcards',
  STUDY_DAYS: 'studyDays',
  CHAT_MESSAGES: 'chatMessages',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.SUBJECTS)) {
        db.createObjectStore(STORES.SUBJECTS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.CHUNKS)) {
        const chunkStore = db.createObjectStore(STORES.CHUNKS, { keyPath: 'id' });
        chunkStore.createIndex('by_subjectId', 'subjectId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.QUIZZES)) {
        db.createObjectStore(STORES.QUIZZES, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.FLASHCARDS)) {
        const cardStore = db.createObjectStore(STORES.FLASHCARDS, { keyPath: 'id' });
        cardStore.createIndex('by_subjectId', 'subjectId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.STUDY_DAYS)) {
        db.createObjectStore(STORES.STUDY_DAYS, { keyPath: 'date' });
      }

      if (!db.objectStoreNames.contains(STORES.CHAT_MESSAGES)) {
        db.createObjectStore(STORES.CHAT_MESSAGES, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function saveSubjectWithChunks(
  subject: SubjectDoc,
  chunks: DocumentChunk[]
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.SUBJECTS, STORES.CHUNKS], 'readwrite');
  tx.objectStore(STORES.SUBJECTS).put(subject);
  const chunkStore = tx.objectStore(STORES.CHUNKS);
  for (const chunk of chunks) {
    chunkStore.put(chunk);
  }
  await txDone(tx);
}

export async function getAllSubjects(): Promise<SubjectDoc[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.SUBJECTS, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.SUBJECTS).getAll());
  return (items as SubjectDoc[]).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getChunksForSubject(subjectId: string): Promise<DocumentChunk[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.CHUNKS, 'readonly');
  const index = tx.objectStore(STORES.CHUNKS).index('by_subjectId');
  const items = await reqToPromise(index.getAll(subjectId));
  return (items as DocumentChunk[]).sort((a, b) => a.chunkIndex - b.chunkIndex);
}

export async function getAllChunks(): Promise<DocumentChunk[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.CHUNKS, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.CHUNKS).getAll());
  return items as DocumentChunk[];
}

export async function deleteSubjectAndChunks(subjectId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.SUBJECTS, STORES.CHUNKS, STORES.FLASHCARDS], 'readwrite');
  tx.objectStore(STORES.SUBJECTS).delete(subjectId);

  const chunkIndex = tx.objectStore(STORES.CHUNKS).index('by_subjectId');
  const chunkKeys = await reqToPromise(chunkIndex.getAllKeys(subjectId));
  const chunkStore = tx.objectStore(STORES.CHUNKS);
  for (const key of chunkKeys) {
    chunkStore.delete(key);
  }

  const cardIndex = tx.objectStore(STORES.FLASHCARDS).index('by_subjectId');
  const cardKeys = await reqToPromise(cardIndex.getAllKeys(subjectId));
  const cardStore = tx.objectStore(STORES.FLASHCARDS);
  for (const key of cardKeys) {
    cardStore.delete(key);
  }

  await txDone(tx);
}

export async function saveQuizAttempt(attempt: QuizAttempt): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.QUIZZES, 'readwrite');
  tx.objectStore(STORES.QUIZZES).put(attempt);
  await txDone(tx);
  await recordStudyActivityToday();
}

export async function getAllQuizAttempts(): Promise<QuizAttempt[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.QUIZZES, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.QUIZZES).getAll());
  return (items as QuizAttempt[]).sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveFlashcards(cards: Flashcard[]): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.FLASHCARDS, 'readwrite');
  const store = tx.objectStore(STORES.FLASHCARDS);
  for (const card of cards) {
    store.put(card);
  }
  await txDone(tx);
}

export async function getAllFlashcards(): Promise<Flashcard[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.FLASHCARDS, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.FLASHCARDS).getAll());
  return (items as Flashcard[]).sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateFlashcardStatus(
  cardId: string,
  status: FlashcardStatus
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.FLASHCARDS, 'readwrite');
  const store = tx.objectStore(STORES.FLASHCARDS);
  const existing = (await reqToPromise(store.get(cardId))) as Flashcard | undefined;
  if (existing) {
    existing.status = status;
    existing.reviewCount = (existing.reviewCount || 0) + 1;
    existing.lastReviewedAt = Date.now();
    store.put(existing);
  }
  await txDone(tx);
  await recordStudyActivityToday();
}

export async function deleteFlashcard(cardId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.FLASHCARDS, 'readwrite');
  tx.objectStore(STORES.FLASHCARDS).delete(cardId);
  await txDone(tx);
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function recordStudyActivityToday(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.STUDY_DAYS, 'readwrite');
  const today = getLocalDateKey();
  tx.objectStore(STORES.STUDY_DAYS).put({ date: today, updatedAt: Date.now() });
  await txDone(tx);
}

export async function getStudyStreakData(): Promise<{
  streakDays: number;
  activeDates: string[];
}> {
  const db = await openDB();
  const tx = db.transaction(STORES.STUDY_DAYS, 'readonly');
  const items = (await reqToPromise(tx.objectStore(STORES.STUDY_DAYS).getAll())) as {
    date: string;
  }[];
  const dateSet = new Set(items.map((i) => i.date));
  const sortedDates = Array.from(dateSet).sort();

  let streak = 0;
  const cursor = new Date();
  // Count today if active, or start from yesterday if user hasn't finished an activity today yet
  if (!dateSet.has(getLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dateSet.has(getLocalDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { streakDays: streak, activeDates: sortedDates };
}

export async function saveChatMessage(msg: ChatMessage): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.CHAT_MESSAGES, 'readwrite');
  tx.objectStore(STORES.CHAT_MESSAGES).put(msg);
  await txDone(tx);
}

export async function getAllChatMessages(): Promise<ChatMessage[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.CHAT_MESSAGES, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.CHAT_MESSAGES).getAll());
  return (items as ChatMessage[]).sort((a, b) => a.createdAt - b.createdAt);
}

export async function clearChatMessages(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.CHAT_MESSAGES, 'readwrite');
  tx.objectStore(STORES.CHAT_MESSAGES).clear();
  await txDone(tx);
}
