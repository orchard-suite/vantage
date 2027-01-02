/**
 * The words on the box under a card's choices, in one place: the page draws
 * them, and the cold reader's text of the card says them, so a card that
 * points at "the box below" is read with its box (VAN-0014).
 */
import type { AskCard, CardChoice } from './questions.ts';

/** What the box under a card asks for: a note beside an approval's choice, a note or a reason on a step, or the reader's own words; and that it takes a pasted picture, where it does (VAN-3065). */
export function cardBox(card: Pick<AskCard, 'kind' | 'step' | 'choices' | 'pictures'>, picked?: CardChoice): string {
  if (card.kind === 'approval') return picked?.note === 'needed' ? `Why ${picked.label.toLowerCase()}? Say it here, then Send` : card.pictures ? 'A note or a pasted picture to go with your choice' : 'A note to go with your choice';
  if (card.step) return 'A note or a pasted picture to go with it, or why you cannot do it';
  return card.choices.length ? 'Or answer in your own words, or paste a picture' : 'Your answer, in words or a pasted picture';
}

/** A header the hub gives a card whose asker wrote none: it says what kind of card it is, and nothing of what it asks. */
const KIND_ONLY = /^(?:Question|Step|A step for you)$/;

/** A card's title in its asker's own words, where they wrote one. */
export function titleOf(card: Pick<AskCard, 'header'>): string | undefined {
  return card.header && !KIND_ONLY.test(card.header) ? card.header : undefined;
}

/** What a card says before it asks: what happened, and what is wrong or at stake, as one short paragraph. */
export function opensWith(card: Pick<AskCard, 'before' | 'why'>): string {
  return [card.before, card.why].filter(Boolean).join(' ');
}

/** The longest question a page says as its one large sentence. */
const SENTENCE_MAX = 160;

/**
 * A card's words cut in two: the question as the one sentence a page says
 * large (VAN-3142 point 4), and what follows it. The sentence is the bold words a
 * question opens with, else its first paragraph when that is one line,
 * else a first line that asks. A question that opens with a list, a link,
 * or a long paragraph has no sentence, and is read whole.
 */
function cut(text: string): readonly [string | undefined, string] {
  const all = text.trim();
  const bold = /^\*\*([^*\n]+)\*\*\s*/.exec(all);
  const line = all.split('\n')[0]!.trim();
  const para = all.split(/\n\s*\n/)[0]!.trim();
  const first = bold ? bold[1]!.trim() : line === para || line.endsWith('?') ? line : '';
  if (!first || first.length > SENTENCE_MAX || /[*`[\]#|<>]/.test(first)) return [undefined, all];
  return [first, all.slice(bold ? bold[0].length : line.length).trim()];
}

/** A card's question as one sentence, when its words open with one. */
export function sentenceOf(text: string): string | undefined {
  return cut(text)[0];
}

/** What a card's words say after its sentence, or all of them when it has none. */
export function afterSentence(text: string): string {
  return cut(text)[1];
}
