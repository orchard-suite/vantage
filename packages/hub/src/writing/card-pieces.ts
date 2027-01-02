/** A card's words as the cold reader gets them (VAN-0014 point 5): each piece its asker wrote, at the place it goes back to, and the lines the hub draws beside them. An ask at the door and a card already open are read the same way. */
import { CHOICE_LINE_MAX, HEADER_MAX, itemTexts, WHY_MAX, type QuestionField } from '@vantage/mcp';
import { WRITTEN_TITLE_MAX } from '@vantage/model/too-long';
import { LINE_MAX, OPTION_MAX } from '../tracking/ask-shape.ts';
import { cardBox } from '../tracking/card-box.ts';
import { stepShape, type Choice } from '../tracking/question-shape.ts';
import { PLAIN_CHOICES } from '../tracking/start-ask.ts';
import { QUESTION_MAX } from '../tracking/state.ts';
import type { Piece } from './words-judge.ts';

/** What the hub says on a card whose asker did not say what stays stuck. */
const WAITS = 'With no answer, this work waits.';

const one = (at: string, is: string, text: string | undefined, max: number): Piece[] => (text?.trim() ? [{ at, is, text: text.trim(), max }] : []);
const many = (at: string, is: string, text: string | undefined, max: number): Piece[] => (text?.trim() ? [{ at, is, text: text.trim(), max, lines: true }] : []);

/** The words an asker wrote on a question or a Start card. */
export interface AskSaid {
  readonly ask: string;
  readonly header?: string | undefined;
  readonly why?: string | undefined;
  readonly choices?: readonly { readonly label: string; readonly line: string; readonly pick?: boolean | undefined; readonly because?: string | undefined }[] | undefined;
  readonly fields?: readonly QuestionField[] | undefined;
  readonly send?: string | undefined;
  readonly stuck?: string | undefined;
}

export const askPieces = (a: AskSaid): Piece[] => [
  ...one('header', 'Title of the card', a.header, HEADER_MAX),
  ...one('why', 'Opens with', a.why, WHY_MAX),
  ...many('ask', 'What it asks', a.ask, QUESTION_MAX),
  ...(a.choices ?? []).flatMap((c, i) => [
    ...one(`choices.${i}.label`, `Choice ${i + 1}${c.pick ? ' (marked Recommended)' : ''}`, c.label, OPTION_MAX),
    ...one(`choices.${i}.line`, `Choice ${i + 1} does`, c.line, CHOICE_LINE_MAX),
    ...one(`choices.${i}.because`, `Why choice ${i + 1} is recommended`, c.because, CHOICE_LINE_MAX),
  ]),
  ...(a.fields ?? []).flatMap((f, i) => [...one(`fields.${i}.label`, `Box ${i + 1} to fill in`, f.label, itemTexts().get('fields.*.label') ?? OPTION_MAX), ...one(`fields.${i}.hint`, `Under box ${i + 1}`, f.hint, itemTexts().get('fields.*.hint') ?? LINE_MAX)]),
  ...one('send', 'The button that sends the boxes', a.send, OPTION_MAX),
  ...one('stuck', 'With no answer', a.stuck, LINE_MAX),
];

/** What the hub draws on that card itself: a Start card's own two choices when its asker sent none, what no answer does, and the box. */
export const askBeside = (a: { readonly plain: boolean; readonly start: boolean; readonly stuck?: string | undefined; readonly choices: readonly Choice[] }): string[] => [
  ...(a.plain ? PLAIN_CHOICES.map((c, i) => `Choice ${i + 1}${c.pick ? ' (marked Recommended)' : ''}: ${c.label}. ${c.line}${c.because ? ` Why it is recommended: ${c.because}` : ''}`) : []),
  ...(a.stuck ? [] : [WAITS]),
  ...(a.start ? [] : [`Under the card, a box to type in, marked: ${cardBox({ choices: a.choices, pictures: true })}`]),
];

/** The words of the steps of one card, each at its place among them; a step left out is one nobody reads again. */
export const stepPieces = (steps: readonly ({ readonly title: string; readonly body?: string | undefined; readonly because?: string | undefined } | undefined)[], late?: string): Piece[] => {
  const n = (i: number): string => (steps.length > 1 ? `Step ${i + 1}` : 'The step');
  const read = steps.flatMap((s, i) =>
    s
      ? [
          ...one(`task.steps.${i}.title`, n(i), s.title, WRITTEN_TITLE_MAX),
          ...many(`task.steps.${i}.body`, `${n(i)}, how to do it`, s.body, QUESTION_MAX - WRITTEN_TITLE_MAX),
          ...one(`task.steps.${i}.because`, `${n(i)}, why only you can do it`, s.because, itemTexts().get('task.steps.*.because') ?? LINE_MAX),
        ]
      : [],
  );
  return read.length ? [...read, ...one('task.late', 'Why this comes after the steps you did before', late, itemTexts().get('task.late') ?? LINE_MAX)] : [];
};

export const stepBeside = (): string[] => {
  const shape = stepShape();
  const choices = shape.choices ?? [];
  return [`Title of the card: ${shape.header}`, `Under it: ${shape.why}`, ...choices.map((c) => `Each step offers ${c.label}: ${c.line}`), WAITS, `Under the card, a box to type in, marked: ${cardBox({ step: true, choices, pictures: true })}`];
};
