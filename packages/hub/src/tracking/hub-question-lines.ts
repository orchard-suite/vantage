/**
 * Each question the hub writes itself, built as the hub builds it, on the
 * fixture world (VAN-0014 point 4). A new hub question is added here with
 * its builder: its test reads it with the rest, and the daily cold reader
 * judges it as a case of its own (scripts/cold/cases).
 */
import { RUN_ASK } from '../catalog/runs.ts';
import { orphanQuestion, ownerQuestion, personLineQuestion, stoppedQuestion, type Candidate } from './hub-questions.ts';
import type { HubQuestion } from './question-shape.ts';
import { RECORD_ASK } from './record-waits.ts';
import { waitQuestion } from './waited.ts';

export const HUB_LINES = ['owner', 'orphan', 'person-line', 'stopped-goal', 'run-ended-badly', 'record-not-accepted'] as const;
export type HubLine = (typeof HUB_LINES)[number];

/** The hub's questions about one item, with two people who could own it; each wait's words are as the hub makes them from what it waited on. */
export function hubLines(key: string, title: string, people: readonly [Candidate, Candidate]): Readonly<Record<HubLine, HubQuestion>> {
  return {
    owner: ownerQuestion(key, people, 'They were the last person to change it.'),
    orphan: orphanQuestion(key),
    'person-line': personLineQuestion(key, 'Has Legal approved the words on the saved cart page?'),
    'stopped-goal': stoppedQuestion('SW-40 (Ship the shop for the spring sale)', `${key} (${title})`, 2),
    'run-ended-badly': waitQuestion(RUN_ASK, '**Turn on the price cache on Shop production failed.**', 'The change to the cache settings was refused: the cache size is over the limit for Shop.', ' [See the job](https://catalog.example/runs/1).'),
    'record-not-accepted': waitQuestion(RECORD_ASK, '**SHOP-2001 (Prices come from one cache) was declined.**', 'Two caches are kept until the old tills are replaced.', ' [The decision](https://hub.example/w/shop/decisions/SHOP-2001).'),
  };
}
