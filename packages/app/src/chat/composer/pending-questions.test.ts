// upstream: t3code asks.questions@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
import { describe, expect, it } from 'bun:test';
import { derivePendingUserInputProgress, pendingQuestions, sproutAnswer } from './pending-questions.ts';

const singleSelectQuestion = {
  id: 'scope',
  header: 'Scope',
  question: 'What should the plan target first?',
  options: [
    { label: 'Orchestration-first', description: 'Focus on orchestration first' },
    { label: 'Node.js', description: 'Reuse TypeScript' },
  ],
  multiSelect: false,
} as const;

describe('pending user input question progress', () => {
  const questions = [singleSelectQuestion, { id: 'compat', header: 'Compat', question: 'How strict should compatibility be?', options: [{ label: 'Keep current envelope', description: 'Preserve current wire format' }], multiSelect: false }] as const;

  it('derives the active question and advancement state', () => {
    expect(derivePendingUserInputProgress(questions, { scope: { selectedOptionValues: ['Orchestration-first'] } }, 0)).toMatchObject({
      questionIndex: 0,
      activeQuestion: questions[0],
      selectedOptionValues: ['Orchestration-first'],
      customAnswer: '',
      resolvedAnswer: 'Orchestration-first',
      answeredQuestionCount: 1,
      isLastQuestion: false,
      isComplete: false,
      canAdvance: true,
    });
  });

  it('advances past an unselected optional single choice', () => {
    const optionalChoice = {
      id: 'extras',
      header: 'Extras',
      question: 'Include extras?',
      options: [
        { label: 'true', description: 'Yes', value: 'true' },
        { label: 'false', description: 'No', value: 'false' },
      ],
      allowCustomAnswer: false,
      required: false,
    } as const;
    const mixed = [optionalChoice, singleSelectQuestion] as const;

    expect(derivePendingUserInputProgress(mixed, {}, 0)).toMatchObject({ canAdvance: true, isComplete: false });
    expect(derivePendingUserInputProgress(mixed, { extras: { attachmentsBlocked: true } }, 0)).toMatchObject({ canAdvance: false });
    expect(derivePendingUserInputProgress(mixed, {}, 1)).toMatchObject({ canAdvance: false });
    expect(derivePendingUserInputProgress(mixed, { scope: { selectedOptionValues: ['Orchestration-first'] } }, 1)).toMatchObject({ canAdvance: true, isComplete: true });
  });
});

describe("Sprout's answer", () => {
  const asked = pendingQuestions([
    { question: 'Which shop?', header: 'Shop', options: [{ label: 'North', description: 'The north shop' }], multiSelect: false },
    { question: 'Which days?', header: 'Days', options: [{ label: 'Monday', description: '' }, { label: 'Friday', description: '' }], multiSelect: true },
  ]);

  it('keys each answer by its question, a typed answer over a choice, and several choices joined', () => {
    expect(sproutAnswer(asked, { '0': { customAnswer: 'The harbor one' }, '1': { selectedOptionValues: ['Friday', 'Monday'] } })).toEqual({ answers: { 'Which shop?': 'The harbor one', 'Which days?': 'Friday, Monday' } });
  });

  it('has none while a question still waits', () => {
    expect(sproutAnswer(asked, { '1': { selectedOptionValues: ['Friday'] } })).toBeUndefined();
  });
});
