import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

interface ChunkInput {
  id: string;
  fileName: string;
  pageNumber: number;
  text: string;
  score?: number;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('403') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API access was denied. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit reached on the Gemini API. Please wait a moment and try again.',
    };
  }
  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: rawMessage };
  }
  return {
    status: 500,
    message: rawMessage || 'An unexpected error occurred while calling Gemini.',
  };
}

function sanitizeChunks(rawChunks: unknown): ChunkInput[] {
  if (!Array.isArray(rawChunks)) return [];
  return rawChunks
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .slice(0, 10)
    .map((c) => ({
      id: typeof c.id === 'string' ? c.id : '',
      fileName: typeof c.fileName === 'string' ? c.fileName.slice(0, 160) : 'Untitled',
      pageNumber: typeof c.pageNumber === 'number' && Number.isFinite(c.pageNumber) ? c.pageNumber : 1,
      text: typeof c.text === 'string' ? c.text.slice(0, 6000) : '',
      score: typeof c.score === 'number' ? c.score : undefined,
    }))
    .filter((c) => c.text.trim().length > 0);
}

function buildContextBlock(chunks: ChunkInput[]): string {
  return chunks
    .map(
      (chunk, idx) =>
        `[Source ${idx + 1} | File: ${chunk.fileName} | Page: ${chunk.pageNumber}]\n${chunk.text}`
    )
    .join('\n\n---\n\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  /**
   * RAG Step 2 (Embedding):
   * Embeds an array of chunk texts or a single query using gemini-embedding-2.
   */
  app.post('/api/embed', async (req: Request, res: Response) => {
    try {
      const { texts, taskType } = req.body as {
        texts?: unknown;
        taskType?: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
      };

      if (!Array.isArray(texts) || texts.length === 0 || texts.length > 64) {
        res.status(400).json({ error: 'Provide between 1 and 64 non-empty text strings to embed.' });
        return;
      }

      const cleanTexts = texts.map((t) => (typeof t === 'string' ? t.slice(0, 8000).trim() : '')).filter(Boolean);
      if (cleanTexts.length !== texts.length) {
        res.status(400).json({ error: 'All texts must be non-empty strings.' });
        return;
      }

      const ai = getAiClient();
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: cleanTexts,
        config: taskType ? { taskType } : undefined,
      });

      const embeddings = (result.embeddings ?? []).map((e) => e.values ?? []);
      if (embeddings.length !== cleanTexts.length || embeddings.some((v) => v.length === 0)) {
        throw new Error('Embedding model returned incomplete vector results.');
      }

      res.json({ embeddings });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * RAG Step 4 (Grounded Generation - Streaming Chat):
   * Receives ONLY the top-K retrieved chunks and the user's question.
   * Streams markdown + LaTeX math back via Server-Sent Events (SSE).
   */
  app.post('/api/chat', async (req: Request, res: Response) => {
    try {
      const { question, chunks: rawChunks, actionMode } = req.body as {
        question?: unknown;
        chunks?: unknown;
        actionMode?: unknown;
      };

      if (typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }

      const chunks = sanitizeChunks(rawChunks);
      if (chunks.length === 0) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.write(`data: ${JSON.stringify({ text: "I couldn't find this in your notes." })}\n\n`);
        res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        res.end();
        return;
      }

      const modeInstructions: Record<string, string> = {
        default: 'Answer clearly, concisely, and accurately using Markdown and LaTeX ($...$ or $$...$$) where helpful.',
        explain_simply: 'Explain the concept simply as if teaching a beginner, using plain language and short paragraphs, grounded strictly in the excerpts.',
        give_example: 'Provide a clear concrete example or worked illustration grounded strictly in the provided excerpts. If no example is supported by the excerpts, say so.',
        summarize_chapter: 'Provide a structured summary with key concepts, definitions, and takeaways strictly from the provided excerpts.',
        exam_5: 'Format your response as a structured 5-mark exam answer (brief definition, 3-4 key points, concise conclusion) using only the provided excerpts.',
        exam_10: 'Format your response as a comprehensive 10-mark exam answer (introduction, detailed breakdown with subheadings, formulas/mechanisms if present, and conclusion) using only the provided excerpts.',
      };

      const modeKey = typeof actionMode === 'string' && actionMode in modeInstructions ? actionMode : 'default';

      const systemInstruction = `You are StudyBuddy, a strict Retrieval-Augmented Generation (RAG) study tutor.
GROUNDING RULES (MANDATORY):
1. Answer ONLY using facts explicitly stated in the <retrieved_chunks> provided below. Do NOT use outside knowledge, assumptions, or extrapolate beyond the text.
2. If the retrieved chunks do NOT contain enough information to answer the question, respond with exact phrase: "I couldn't find this in your notes." followed by at most one brief sentence stating what topics the retrieved excerpts cover instead.
3. Cite your sources inline whenever stating facts using the exact format [Source 1], [Source 2], etc., matching the source numbers in <retrieved_chunks>.
4. Style instruction: ${modeInstructions[modeKey]}`;

      const userPrompt = `<retrieved_chunks>\n${buildContextBlock(chunks)}\n</retrieved_chunks>\n\nQuestion: ${question.trim()}`;

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const ai = getAiClient();
      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction,
        },
      });

      for await (const chunk of stream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  /**
   * Grounded Quiz Generator:
   * Generates MCQs + short-answer questions strictly from retrieved chunks.
   */
  app.post('/api/quiz', async (req: Request, res: Response) => {
    try {
      const { chunks: rawChunks, count, difficulty, topic } = req.body as {
        chunks?: unknown;
        count?: unknown;
        difficulty?: unknown;
        topic?: unknown;
      };

      const chunks = sanitizeChunks(rawChunks);
      if (chunks.length === 0) {
        res.status(400).json({ error: 'No retrieved chunks provided for quiz generation.' });
        return;
      }

      const numQuestions = Math.min(10, Math.max(5, Number(count) || 5));
      const diff = difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'medium';
      const topicFocus = typeof topic === 'string' && topic.trim() ? `Focus area: "${topic.trim()}".` : 'Cover the key concepts across the excerpts.';

      const mcqCount = Math.max(3, Math.ceil(numQuestions * 0.7));
      const shortCount = Math.max(1, numQuestions - mcqCount);

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `<retrieved_chunks>\n${buildContextBlock(chunks)}\n</retrieved_chunks>\n\nGenerate exactly ${numQuestions} study quiz questions (${mcqCount} multiple-choice with 4 options and ${shortCount} short-answer questions) at "${diff}" difficulty. ${topicFocus} Every question, answer, and explanation must come strictly from the retrieved chunks above. Reference the 1-based sourceIndex (1 to ${chunks.length}) of the chunk supporting each question.`,
        config: {
          systemInstruction:
            'You are a strict RAG exam generator. Create questions grounded exclusively in the provided excerpts. For short_answer questions, provide an empty options array [].',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING, description: '"mcq" or "short_answer"' },
                    question: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Exactly 4 options for mcq, or [] for short_answer',
                    },
                    correctAnswer: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    topicTag: { type: Type.STRING, description: 'Short 2-4 word topic name' },
                    sourceIndex: { type: Type.INTEGER, description: '1-based index into retrieved chunks' },
                  },
                  required: ['type', 'question', 'options', 'correctAnswer', 'explanation', 'topicTag', 'sourceIndex'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{"questions":[]}');
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * Grade Short-Answer Quiz Question:
   * Uses retrieved chunk context + expected answer to evaluate student's free-text response.
   */
  app.post('/api/quiz/grade', async (req: Request, res: Response) => {
    try {
      const { question, expectedAnswer, studentAnswer, sourceText } = req.body as {
        question?: string;
        expectedAnswer?: string;
        studentAnswer?: string;
        sourceText?: string;
      };

      if (!question || !expectedAnswer || !studentAnswer) {
        res.status(400).json({ error: 'Question, expectedAnswer, and studentAnswer are required.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Source excerpt:\n${(sourceText || '').slice(0, 3000)}\n\nQuestion: ${question}\nReference Answer: ${expectedAnswer}\nStudent Answer: ${studentAnswer}\n\nGrade whether the student answer captures the core meaning accurately.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isCorrect: { type: Type.BOOLEAN },
              feedback: { type: Type.STRING },
            },
            required: ['isCorrect', 'feedback'],
          },
        },
      });

      res.json(JSON.parse(response.text || '{"isCorrect":false,"feedback":""}'));
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * Grounded Flashcards Generator:
   * Generates concise study flashcards strictly from retrieved chunks.
   */
  app.post('/api/flashcards', async (req: Request, res: Response) => {
    try {
      const { chunks: rawChunks, count, topic } = req.body as {
        chunks?: unknown;
        count?: unknown;
        topic?: unknown;
      };

      const chunks = sanitizeChunks(rawChunks);
      if (chunks.length === 0) {
        res.status(400).json({ error: 'No retrieved chunks provided for flashcard generation.' });
        return;
      }

      const cardCount = Math.min(12, Math.max(4, Number(count) || 8));
      const topicFocus = typeof topic === 'string' && topic.trim() ? `Focus specifically on "${topic.trim()}".` : 'Cover the most testable definitions, formulas, and facts.';

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `<retrieved_chunks>\n${buildContextBlock(chunks)}\n</retrieved_chunks>\n\nCreate ${cardCount} high-yield study flashcards grounded strictly in the retrieved chunks. ${topicFocus} Each card needs a clear question/prompt on the front, a concise accurate answer on the back (Markdown/LaTeX allowed), a short topicTag, and the 1-based sourceIndex (1 to ${chunks.length}).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cards: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    front: { type: Type.STRING },
                    back: { type: Type.STRING },
                    topicTag: { type: Type.STRING },
                    sourceIndex: { type: Type.INTEGER },
                  },
                  required: ['front', 'back', 'topicTag', 'sourceIndex'],
                },
              },
            },
            required: ['cards'],
          },
        },
      });

      res.json(JSON.parse(response.text || '{"cards":[]}'));
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * RAG Evaluation Endpoint:
   * Runs one test question + expected answer through grounded generation using ONLY the retrieved chunks,
   * then evaluates retrieval hit rate and answer accuracy.
   */
  app.post('/api/evaluate', async (req: Request, res: Response) => {
    try {
      const { question, expectedAnswer, chunks: rawChunks } = req.body as {
        question?: unknown;
        expectedAnswer?: unknown;
        chunks?: unknown;
      };

      if (typeof question !== 'string' || typeof expectedAnswer !== 'string' || !question.trim() || !expectedAnswer.trim()) {
        res.status(400).json({ error: 'Both question and expectedAnswer are required.' });
        return;
      }

      const chunks = sanitizeChunks(rawChunks);
      const ai = getAiClient();

      // Step 1: Grounded RAG generation using ONLY the retrieved chunks + question
      let generatedAnswer = "I couldn't find this in your notes.";
      if (chunks.length > 0) {
        const genResp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `<retrieved_chunks>\n${buildContextBlock(chunks)}\n</retrieved_chunks>\n\nQuestion: ${question.trim()}`,
          config: {
            systemInstruction:
              'Answer ONLY using the facts explicitly stated in <retrieved_chunks>. If the chunks do not contain the answer, respond exactly with: "I couldn\'t find this in your notes." Keep the answer concise and factual.',
          },
        });
        generatedAnswer = (genResp.text || "I couldn't find this in your notes.").trim();
      }

      // Step 2: Judge retrieval hit and answer accuracy against expectedAnswer
      const judgeResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `<retrieved_chunks>\n${buildContextBlock(chunks)}\n</retrieved_chunks>\n\nQuestion: ${question.trim()}\nExpected Answer: ${expectedAnswer.trim()}\nRAG Generated Answer: ${generatedAnswer}\n\nEvaluate two metrics:\n1. retrievalHit (boolean): Do the <retrieved_chunks> contain the necessary facts to support the Expected Answer?\n2. accuracyScore (integer 0-100): How accurately does the RAG Generated Answer match the Expected Answer without hallucination? (0 if it refused when facts were missing or gave wrong facts; 100 if fully accurate).\n3. isAccurate (boolean): true if accuracyScore >= 70.\n4. reason (string): 1 short sentence explaining the judgment.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              retrievalHit: { type: Type.BOOLEAN },
              accuracyScore: { type: Type.INTEGER },
              isAccurate: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
            },
            required: ['retrievalHit', 'accuracyScore', 'isAccurate', 'reason'],
          },
        },
      });

      const judgment = JSON.parse(judgeResp.text || '{"retrievalHit":false,"accuracyScore":0,"isAccurate":false,"reason":"Evaluation failed"}');

      res.json({
        generatedAnswer,
        retrievalHit: Boolean(judgment.retrievalHit),
        accuracyScore: Math.min(100, Math.max(0, Number(judgment.accuracyScore) || 0)),
        isAccurate: Boolean(judgment.isAccurate),
        reason: String(judgment.reason || ''),
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Vite dev middleware or production static assets
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyBuddy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudyBuddy server:', err);
  process.exit(1);
});
