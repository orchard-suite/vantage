/**
 * The questions a page of a guide asks its reader (VAN-5102). They live in
 * the page's own Markdown, in one fenced `quiz` block at its end, so they
 * move, change, and are reviewed with the words they are about. The block
 * holds the answers, so it is cut out wherever the page is drawn, searched,
 * or read as text: only a guide's own quiz reads it.
 */
import { parse } from 'yaml';
import { z } from 'zod';

const Question = z.object({ ask: z.string().min(1).max(300), right: z.string().min(1).max(200), wrong: z.array(z.string().min(1).max(200)).min(2).max(4), why: z.string().min(1).max(400), part: z.string().max(120).optional() }).strict();
const Word = z.object({ word: z.string().min(1).max(60), means: z.string().min(1).max(200) }).strict();
/** `part` names the heading of the page that explains the answer, for whoever got it wrong. */
export type QuizQuestion = z.output<typeof Question>;
/** A word the page teaches, and what it means. */
export type QuizWord = z.output<typeof Word>;

export interface PageQuiz {
  readonly questions: readonly QuizQuestion[];
  readonly words: readonly QuizWord[];
  /** What of the block cannot be read, in plain words. */
  readonly faults: readonly string[];
}

const BLOCK = /^```quiz[ \t]*\n([\s\S]*?)^```[ \t]*(?:\n|$)/gm;

/** A page's Markdown as every reader gets it: without its questions, whose answers stand beside them. */
export const withoutQuiz = (markdown: string): string => (markdown.includes('```quiz') ? markdown.replace(BLOCK, '').replace(/\n{3,}$/, '\n') : markdown);

/** The questions and words of a page, and every fault in how they are written. */
export function quizOf(markdown: string): PageQuiz {
  const questions: QuizQuestion[] = [];
  const words: QuizWord[] = [];
  const faults: string[] = [];
  for (const [, body] of markdown.matchAll(BLOCK)) {
    let list: unknown;
    try {
      list = parse(body!);
    } catch (err) {
      faults.push(`the block is not YAML: ${(err as Error).message.split('\n', 1)[0]}`);
      continue;
    }
    if (!Array.isArray(list)) {
      faults.push('the block is not a list of questions');
      continue;
    }
    list.forEach((entry: unknown, i) => {
      const isWord = typeof entry === 'object' && entry !== null && 'word' in entry;
      const read = isWord ? Word.safeParse(entry) : Question.safeParse(entry);
      if (!read.success) {
        const at = read.error.issues[0]!;
        faults.push(`entry ${i + 1}: ${at.path.join('.') || 'the entry'}: ${at.message}`);
      } else if (isWord) words.push(read.data as QuizWord);
      else {
        const q = read.data as QuizQuestion;
        if (new Set([q.right, ...q.wrong]).size !== q.wrong.length + 1) faults.push(`entry ${i + 1}: two of its answers are the same`);
        else questions.push(q);
      }
    });
  }
  const twice = questions.find((q, i) => questions.findIndex((x) => x.ask === q.ask) !== i);
  if (twice) faults.push(`"${twice.ask}" is asked twice`);
  return { questions, words, faults };
}
