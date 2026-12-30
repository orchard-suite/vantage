/**
 * How far an item's code got, as its card says it beside the item's own
 * state (VAN-3170), on a kind whose people move the items: the stage in a
 * word or two, and when the two do not match, which one is ahead.
 */
import { calendarDay, dayOf } from '../day.ts';
import type { CodeAt } from '../tracking/proof-reach.ts';

export interface CodeModel {
  readonly text: string;
  readonly title: string;
  readonly gap?: CodeAt['gap'];
}

const GAP: Readonly<Record<NonNullable<CodeAt['gap']>, string>> = { behind: ', card is behind', ahead: ', card is ahead' };

export function codeModel(c: CodeAt): CodeModel {
  return {
    text: `Code: ${c.text}${c.gap ? GAP[c.gap] : ''}`,
    title: `Its code got here on ${calendarDay(dayOf(c.at))}. People move this card, so it stays where they put it.`,
    ...(c.gap ? { gap: c.gap } : {}),
  };
}
