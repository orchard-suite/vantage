/** What a reader put in a prompt's blanks, and how each goes into the prompt (prompt-form.tsx). */
import type { OrreryThing } from '../../../hub/src/widgets/orrery-things.ts';
import { visibleText } from '../../../render/src/doc-prompt.ts';
import type { PromptBlank } from '../../../render/src/prompt-blanks.ts';

export interface Answer {
  /** What its field shows. */
  readonly words: string;
  /** The thing in Orrery it was picked as. */
  readonly thing?: OrreryThing;
}

/** The reader's answers, by their blanks' keys. */
export type Filled = Readonly<Record<string, Answer>>;

export interface FieldProps {
  readonly id: string;
  readonly blank: PromptBlank;
  readonly value: Answer;
  readonly missed: boolean;
  readonly onChange: (value: Answer) => void;
  readonly onNext: () => void;
}

/** An answer's words as they are sent: one line, nothing hidden in it. */
export const answerWords = (a: Answer | undefined): string => visibleText(a?.words ?? '').replace(/\s+/g, ' ').trim();

/** What a blank holds as it is sent: a thing goes with its link. */
export function valueOf(filled: Filled, blank: PromptBlank): string {
  const answer = filled[blank.key];
  const words = answerWords(answer);
  return words && answer?.thing?.link ? `${words} (${answer.thing.link})` : words;
}

/** The answers with one changed. What was picked within a thing goes when that thing does. */
export function answered(filled: Filled, blanks: readonly PromptBlank[], blank: PromptBlank, answer: Answer): Filled {
  const next: Record<string, Answer> = { ...filled, [blank.key]: answer };
  if (filled[blank.key]?.thing?.id !== answer.thing?.id) for (const b of blanks) if (b.within === blank.key && next[b.key]?.thing) delete next[b.key];
  return next;
}
