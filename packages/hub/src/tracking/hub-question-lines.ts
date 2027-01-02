/**
 * Each question the hub writes itself, built as the hub builds it, on the
 * fixture world (VAN-0014 point 4). A new hub question is added here with
 * its builder: its test reads it with the rest, and the daily cold reader
 * judges it as a case of its own (scripts/cold/cases).
 */
import { FULFIL_ASK, RUN_ASK } from '../catalog/runs.ts';
import { approveQuestion, followQuestion, RESOLVE_IT, WITHDRAW_IT, droppedPartsQuestion, droppedWorkQuestion, mayStartQuestion, orphanQuestion, personLineQuestion, replyQuestion, solvedQuestion, stoppedQuestion, uncheckedQuestion } from './hub-questions.ts';
import type { HubQuestion } from './question-shape.ts';
import { RECORD_ASK } from './record-waits.ts';
import { waitQuestion } from './waited.ts';

export const HUB_LINES = ['orphan', 'person-line', 'stopped-goal', 'run-ended-badly', 'action-ended-badly', 'record-not-accepted', 'dropped-work', 'dropped-parts', 'start', 'approve', 'reply', 'no-answer', 'solved', 'answered', 'unchecked'] as const;
export type HubLine = (typeof HUB_LINES)[number];

/** The hub's questions about one item; each wait's words are as the hub makes them from what it waited on. */
export function hubLines(key: string, title: string): Readonly<Record<HubLine, HubQuestion>> {
  return {
    orphan: orphanQuestion(key),
    'person-line': personLineQuestion(key, 'Has Legal approved the words on the saved cart page?'),
    'stopped-goal': stoppedQuestion('SW-40 (Ship the shop for the spring sale)', `${key} (${title})`, 2, ['Dec 14, 2:05 PM: It failed: the price feed refused its key.', 'Dec 14, 2:31 PM: It stopped checking in, so the hub let go of the work for it.']),
    'run-ended-badly': waitQuestion(RUN_ASK, '**Turn on the price cache on Shop production failed.**', 'The change to the cache settings was refused: the cache size is over the limit for Shop.', ' [See the job](https://catalog.example/runs/1).'),
    'action-ended-badly': waitQuestion(FULFIL_ASK, '**Reset access (Bob, The till), approved by Ada failed.**', 'The till refused the reset: Bob is signed in on it now.', ' [See the run](https://catalog.example/runs/2).'),
    'dropped-work': droppedWorkQuestion(key, [
      { key: 'HOME-5', title: 'A second price feed', url: 'https://home.example/w/home/work/HOME-5', state: 'Declined', on: '2026-12-14', why: 'The shop already reads one price feed. A second one would let two prices disagree.', next: [{ key: 'HOME-9', title: 'The price feed reads sale prices too', url: 'https://home.example/w/home/work/HOME-9', class: 'not-started' }] },
    ]),
    'dropped-parts': droppedPartsQuestion(key, [
      { key: 'SW-41', title: 'Keep a saved cart for 30 days', url: 'https://hub.example/w/shop/work/SW-41', state: 'Dropped', on: '2026-12-14', why: 'Too few shoppers asked for it.', next: [] },
      { key: 'SW-42', title: 'Open a saved cart on a phone', url: 'https://hub.example/w/shop/work/SW-42', state: 'Dropped', on: '2026-12-14', why: 'Too few shoppers asked for it.', next: [] },
    ]),
    solved: solvedQuestion(key, 'resolved'),
    answered: solvedQuestion(key, 'answered', false, 'Your cart is kept for 30 days on the device you used.\n\nFrom the help pages: [Your saved cart](https://hub.example/w/shop/help#saved-cart)'),
    unchecked: uncheckedQuestion('Monday, Jan 4', 3, 'the agent stopped before it was done.'),
    start: mayStartQuestion('Bo', 'Shop', [`${key} (${title})`, 'SW-41 (Show the sale price on the cart page)'], 'Ship the shop for the spring sale'),
    approve: approveQuestion(key, title, 'Something to buy', [{ title: 'Store', value: 'North' }, { title: 'What it costs a month', value: 40 }], 'Shoppers lose what they picked when they close the page. The cart service we want to pay for keeps it for them.'),
    reply: replyQuestion(key, title, { text: 'We keep your cart for 30 days on the device you used. If you sign in, it follows you to any other device.', files: ['saved-carts.pdf'] }, 'My cart was empty when I came back the next day. How long do you keep it?'),
    'no-answer': followQuestion(key, title, { sent: 2, days: 2, asked: 'Which phone do you use, and do you sign in before you shop?', may: [RESOLVE_IT, WITHDRAW_IT] }),
    'record-not-accepted': waitQuestion(RECORD_ASK, '**SHOP-2001 (Prices come from one cache) was declined.**', 'Two caches are kept until the old tills are replaced.', ' [The decision](https://hub.example/w/shop/decisions/SHOP-2001).'),
  };
}
