/**
 * The cards that wait on a person, as the day's part of their friction
 * score (VAN-3196). The Inbox builder hands each built Inbox here, and the
 * day keeps its last build: one count for each kind of card, sorted by
 * what it asks of the person. A question takes the `asks` its agent named
 * (VAN-3186); a task is a step; a proposed record and a record clash are
 * rulings; a mention a person wrote is a person's ask. Everything else is
 * one of two things. A gate is a card that waits for the person's own
 * move because someone chose that a person makes it: an OK, a start, a
 * triage. Upkeep is a card the hub raised about the state of things,
 * which is not the person's to do: the target for it is none. A question
 * from before agents had to say which it asks is unsorted, never guessed.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import type { Desk, DeskRow } from '../desk/queue.ts';
import type { ItemState } from '../tracking/state.ts';
import { questionFor } from '../tracking/questions.ts';
import { zoneOf } from '../jobs/fire.ts';
import { clockIn } from '../day.ts';
import { keepLives } from './lives.ts';

/** What a card asks of its person: the three things an agent may ask (VAN-3186), a person's own ask, an older question nobody sorted, a gate, or upkeep. */
export const NEEDS = ['ruling', 'choice', 'step', 'person', 'unsorted', 'gate', 'upkeep'] as const;
export type Need = (typeof NEEDS)[number];

/** The upkeep cards' own words, for a day kept before gates and upkeep were told apart. */
const UPKEEP_WORDS: ReadonlySet<string> = new Set(['noticed', 'old links', 'orphan', 'not checked', 'stopped', 'overdue', 'due soon', 'off your Inbox']);

/** The needs that truly wait on the person. */
export const REAL: ReadonlySet<Need> = new Set(['ruling', 'choice', 'step', 'person']);

/** The measure a day's cards are kept under. */
export const CARD = 'card';

/** What one card asks of its person, from its form and, for a question, the `asks` its agent named. */
export function needOf(row: Pick<DeskRow, 'form' | 'who' | 'lane'>, q?: Pick<ItemState['questions'][number], 'asks' | 'step'>): Need {
  switch (row.form) {
    case 'question':
      if (q?.asks === 'ruling') return 'ruling';
      if (q?.asks === 'choice') return 'choice';
      if (q?.asks === 'yours' || q?.step) return 'step';
      // A yes is an OK a rule keeps for the person, the act itself the agent's (ORC-2007).
      if (q?.asks === 'yes') return 'gate';
      return row.who.kind === 'person' ? 'person' : q && !q.asks && row.who.kind === 'agent' ? 'unsorted' : 'gate';
    case 'task':
      return 'step';
    case 'record':
    case 'conflict':
      return 'ruling';
    case 'mention':
      return 'person';
    default:
      // The Inbox's own lane says which: what it files under Check is upkeep.
      return row.lane === 'check' ? 'upkeep' : 'gate';
  }
}

/** A card's own words for its kind, without the count some carry ("noticed 16 times", "67 old links"), so one kind stays one kind. */
export const kindOf = (what: string): string => what.replace(/^\d+\s+/, '').replace(/\s+\d+\s+times$/, '');

/** A day's part for one kind of card: what it asks of the person, then the card's own words for its kind. */
export const cardPart = (need: Need, what: string): string => `${need}|${kindOf(what)}`;

/** The need and the words a card part holds. */
export function partOf(part: string): { readonly need: Need; readonly what: string } {
  const at = part.indexOf('|');
  const need = part.slice(0, at) as Need;
  const what = part.slice(at + 1);
  return { need: (NEEDS as readonly string[]).includes(need) ? need : UPKEEP_WORDS.has(what) ? 'upkeep' : 'gate', what };
}

/** Each card of a built Inbox with what it asks of its person. */
export async function needsOf(db: Db, p: Principal, desk: Pick<Desk, 'rows'>): Promise<{ readonly row: DeskRow; readonly need: Need }[]> {
  const keys = desk.rows.filter((r) => r.form === 'question').map((r) => r.key);
  const items = keys.length ? await db.query<{ key: string; questions: ItemState['questions'] }>('select key, questions from items where org_id = $1 and key = any($2::text[])', [p.orgId, keys]) : [];
  const asked = new Map(items.map((i) => [i.key, questionFor(i, p)]));
  return desk.rows.map((row) => ({ row, need: needOf(row, row.form === 'question' ? asked.get(row.key) : undefined) }));
}

/** Keeps a built Inbox as the person's cards for the day it was built in, in their time zone: the day's last build stands, with its total under the empty part. */
export async function keepCards(db: Db, p: Principal, desk: Pick<Desk, 'rows'>, at = new Date()): Promise<void> {
  const cards = await needsOf(db, p, desk);
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(cardPart(c.need, c.row.what), (counts.get(cardPart(c.need, c.row.what)) ?? 0) + 1);
  // Each card's own life is kept beside the day's count: how long it waits and who ends it.
  await keepLives(db, p, cards, at);
  const day = clockIn(await zoneOf(db, p.userId), at).day;
  await db.transaction(async (tx) => {
    await tx.query('delete from person_days where org_id = $1 and user_id = $2 and day = $3 and measure = $4', [p.orgId, p.userId, day, CARD]);
    // The total stands even at none, so a day with no cards reads as none, never as not counted.
    counts.set('', desk.rows.length);
    await tx.query(
      `insert into person_days (org_id, user_id, day, measure, part, n) select $1, $2, $3, $4, part, n from unnest($5::text[], $6::int[]) as c(part, n)`,
      [p.orgId, p.userId, day, CARD, [...counts.keys()], [...counts.values()]],
    );
  });
}
