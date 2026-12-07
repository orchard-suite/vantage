// upstream: t3code asks.questions@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The questions Sprout waits on, as the panel above the message box walks
 * them: one at a time, each answered by a choice or the person's own words
 * in the box. T3's answers carry context chips and attachments; Sprout's
 * are words only, so those parts are left out. Claude Code takes each
 * answer keyed by its question's words, choices joined with commas.
 */
import type { Answer, Question } from '../../../../hub/src/sprout/contract.ts';
import { buildPendingUserInputAnswers, normalizeSelectedOptionValues, resolvePendingUserInputAnswer, type PendingUserInputAnswer, type PendingUserInputDraftAnswer, type PendingUserInputQuestion } from './pending-user-input.ts';

/** A question of Sprout's, with the id the drafts key it by: its place in the ask. */
export type PendingQuestion = Question & PendingUserInputQuestion;

export function pendingQuestions(questions: readonly Question[]): PendingQuestion[] {
  return questions.map((q, i) => ({ ...q, id: String(i) }));
}

export interface PendingUserInputProgress<Q extends PendingUserInputQuestion = PendingUserInputQuestion> {
  questionIndex: number;
  activeQuestion: Q | null;
  activeDraft: PendingUserInputDraftAnswer | undefined;
  selectedOptionValues: ReadonlyArray<string>;
  customAnswer: string;
  resolvedAnswer: PendingUserInputAnswer | null;
  usingCustomAnswer: boolean;
  answeredQuestionCount: number;
  isLastQuestion: boolean;
  isComplete: boolean;
  canAdvance: boolean;
}

function countAnsweredPendingUserInputQuestions(questions: ReadonlyArray<PendingUserInputQuestion>, draftAnswers: Record<string, PendingUserInputDraftAnswer>): number {
  return questions.reduce((count, question) => (resolvePendingUserInputAnswer(question, draftAnswers[question.id]) !== null ? count + 1 : count), 0);
}

export function derivePendingUserInputProgress<Q extends PendingUserInputQuestion>(questions: ReadonlyArray<Q>, draftAnswers: Record<string, PendingUserInputDraftAnswer>, questionIndex: number): PendingUserInputProgress<Q> {
  const normalizedQuestionIndex = questions.length === 0 ? 0 : Math.max(0, Math.min(questionIndex, questions.length - 1));
  const activeQuestion = questions[normalizedQuestionIndex] ?? null;
  const activeDraft = activeQuestion ? draftAnswers[activeQuestion.id] : undefined;
  const resolvedAnswer = activeQuestion ? resolvePendingUserInputAnswer(activeQuestion, activeDraft) : null;
  const customAnswer = activeQuestion?.allowCustomAnswer === false ? '' : (activeDraft?.customAnswer ?? '');
  const answeredQuestionCount = countAnsweredPendingUserInputQuestions(questions, draftAnswers);
  const isLastQuestion = questions.length === 0 ? true : normalizedQuestionIndex >= questions.length - 1;

  return {
    questionIndex: normalizedQuestionIndex,
    activeQuestion,
    activeDraft,
    selectedOptionValues: activeQuestion ? normalizeSelectedOptionValues(activeQuestion, activeDraft?.selectedOptionValues) : [],
    customAnswer,
    resolvedAnswer,
    usingCustomAnswer: (activeQuestion?.initialAnswer !== undefined ? customAnswer : customAnswer.trim()).length > 0,
    answeredQuestionCount,
    isLastQuestion,
    isComplete: buildPendingUserInputAnswers(questions, draftAnswers) !== null,
    canAdvance: activeQuestion !== null && buildPendingUserInputAnswers([activeQuestion], draftAnswers) !== null,
  };
}

/** Sprout's answer to every question, or undefined while one still needs one. */
export function sproutAnswer(questions: readonly PendingQuestion[], drafts: Record<string, PendingUserInputDraftAnswer>): Answer | undefined {
  const built = buildPendingUserInputAnswers(questions, drafts);
  if (built === null) return undefined;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const a = built[q.id];
    if (a !== undefined) answers[q.question] = typeof a === 'string' ? a : a.join(', ');
  }
  return { answers };
}
