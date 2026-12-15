/**
 * The words on the box under a card's choices, in one place: the page draws
 * them, and the cold reader's text of the card says them, so a card that
 * points at "the box below" is read with its box (VAN-0014).
 */
import type { AskCard, CardChoice } from './questions.ts';

/** What the box under a card asks for: a note beside an approval's choice, a note or a reason on a step, or the reader's own words. */
export function cardBox(card: Pick<AskCard, 'kind' | 'step' | 'choices'>, picked?: CardChoice): string {
  if (card.kind === 'approval') return picked?.note === 'needed' ? `Why ${picked.label.toLowerCase()}? Say it here, then Send` : 'A note to go with your choice';
  if (card.step) return 'A note to go with it, or why you cannot do it';
  return card.choices.length ? 'Or answer in your own words' : 'Your answer';
}
