/**
 * What a press or an edit rests on still stands (VANW-7758). A page the
 * app draws is read at one place in the feed, and each write the app sends
 * says it (SEEN_HEADER in web/app-paths.ts). Here the write reads what
 * others did to its item after that place, inside its own transaction with
 * the item locked, and is refused only when one of those changes is
 * something the write rests on: a move rests on the step and, going
 * forward, on the text; an edit rests on the field it writes over. A note,
 * a claim, or a tick stops nothing. The person's own changes stop nothing
 * either: they made them. A write that names no place, an agent's or a
 * script's, is taken as before.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { classOf, kindById, stateOf, type KindDef } from './kinds.ts';
import type { Actor } from './store.ts';
import type { EventData, ItemState } from './state.ts';

/** What the reader's side of a refusal reads: its words, and that the thing moved on since the page was read. */
export const movedOn = (say: string): HttpError => new HttpError(409, say, { say, moved: true });

const PAGE = 'since you opened this page';
type Change = Extract<EventData, { type: 'changed' }>;
type Item = Pick<ItemState, 'id' | 'kindId' | 'position' | 'state' | 'class'>;

/** What others did to the item after the page was read, oldest first; none for one made since, which the page never showed. Reads nothing when the item stood still. */
async function later(db: Db, p: Principal, me: Actor, s: Item): Promise<EventData[]> {
  if (p.seen === undefined || s.position <= p.seen) return [];
  const rows = await db.query<{ data: EventData; mine: boolean }>(
    'select data, coalesce(actor_id = $3 and actor_kind = $4 and agent_id is null, false) as mine from item_events where item_id = $1 and position > $2 order by position',
    [s.id, p.seen, me.userId, me.kind],
  );
  if (rows.some((r) => r.data.type === 'created')) return [];
  return rows.filter((r) => !r.mine).map((r) => r.data);
}

const isMove = (d: EventData): boolean => d.type === 'moved' || d.type === 'rekinded' || d.type === 'erased';
const newText = (d: EventData): boolean => d.type === 'changed' && d.bodyId !== undefined;

/** Where the item stands now, as the start of a refusal. */
function standsNow(def: KindDef | undefined, s: Item): string {
  if (s.class === 'done') return 'This item is done now';
  const at = (def && stateOf(def, s.state)?.text) ?? s.state;
  return s.class === 'parked' ? `This item is ${at.toLowerCase()} now` : `This item moved to ${at} ${PAGE}`;
}

/** Whether a move is a person's yes to what the item says. */
const approves = (def: KindDef | undefined, from: string, to: string): boolean => def?.moves.some((m) => m.from === from && m.to === to && (m.approval || m.label === 'accept')) ?? false;

const RANK: Readonly<Record<ItemState['class'], number>> = { 'not-started': 0, 'in-progress': 1, done: 2, parked: -1 };

/** Refuses a move of an item that took another step, or, going forward, whose text was rewritten, since the page was read. */
export async function refuseMovedOn(db: Db, p: Principal, me: Actor, s: Item, to: string): Promise<void> {
  const since = await later(db, p, me, s);
  if (since.length) await refuseMove(db, since, s, to);
}

async function refuseMove(db: Db, since: readonly EventData[], s: Item, to: string): Promise<void> {
  const def = (await kindById(db, s.kindId))?.definition;
  if (since.some(isMove)) throw movedOn(`${standsNow(def, s)}, so it was not moved.`);
  const into = def && classOf(def, to);
  if (since.some(newText) && into && into !== 'parked' && RANK[into] >= RANK[s.class]) throw movedOn(approves(def, s.state, to) ? `The plan changed ${PAGE}, so your approval was not sent.` : `The text changed ${PAGE}, so it was not moved.`);
}

/** Refuses a start of an item that ended, took another step, was rewritten, or was started by someone else since the page was read. */
export async function refuseStart(db: Db, p: Principal, me: Actor, s: Item): Promise<void> {
  if (p.seen === undefined || s.position <= p.seen) return;
  const since = await later(db, p, me, s);
  const closed = s.class === 'done' || s.class === 'parked';
  if (closed || since.some(isMove)) throw movedOn(`${standsNow((await kindById(db, s.kindId))?.definition, s)}, so nothing was started.`);
  if (since.some(newText)) throw movedOn(`The plan changed ${PAGE}, so nothing was started.`);
  if (since.some((d) => d.type === 'go')) throw movedOn(`Someone started it ${PAGE}, so nothing was started.`);
}

/** The part of the item two changes both write, in a person's words, or none: a later change to it is one this write would undo unseen. */
function clash(mine: EventData, theirs: EventData): string | undefined {
  switch (mine.type) {
    case 'changed':
      return theirs.type === 'changed' || theirs.type === 'relabeled' ? sameField(mine, theirs) : undefined;
    case 'tagged':
      return theirs.type === 'tagged' ? 'The tags' : undefined;
    case 'allocated':
      return theirs.type === 'allocated' ? "The teams' shares" : undefined;
    case 'assigned':
      return theirs.type === 'assigned' ? 'The owner' : undefined;
    case 'delegated':
      return theirs.type === 'delegated' || theirs.type === 'assigned' ? 'Who works on it' : undefined;
    case 'scoped':
      return theirs.type === 'scoped' ? 'What it serves' : undefined;
    case 'planned':
      return theirs.type === 'planned' ? 'Its plan' : undefined;
    case 'linked':
    case 'unlinked':
      return mine.rel === 'part-of' && (theirs.type === 'linked' || theirs.type === 'unlinked') && theirs.rel === 'part-of' ? 'What it is part of' : undefined;
    case 'answered':
      return theirs.type === 'reworded' && theirs.asked === mine.asked ? 'The question' : undefined;
    default:
      return undefined;
  }
}

function sameField(mine: Change, theirs: Change | Extract<EventData, { type: 'relabeled' }>): string | undefined {
  if (theirs.type === 'changed') {
    if (mine.title !== undefined && theirs.title !== undefined) return 'The title';
    if (mine.bodyId !== undefined && theirs.bodyId !== undefined) return 'The text';
  }
  const label = Object.keys(mine.labels ?? {}).find((k) => theirs.labels?.[k] !== undefined);
  return label && `The ${label.replace(/[-_]/g, ' ')}`;
}

/** Refuses a write to an item whose events rest on something another person or an agent changed since the page was read. */
export async function refuseOverSeen(db: Db, p: Principal, me: Actor, s: Item | undefined, events: readonly { readonly id: string; readonly data: EventData }[]): Promise<void> {
  if (!s) return;
  const own = events.filter((e) => e.id === s.id).map((e) => e.data);
  if (!own.length) return;
  const since = await later(db, p, me, s);
  if (!since.length) return;
  // A write that is a move first is a press on the item's step; a yes to the plan, or to its start, given by an answer rests on the text alone.
  const first = own[0]!;
  if (first.type === 'moved') await refuseMove(db, since, s, first.to);
  else if (since.some(newText)) {
    if (own.some((d) => d.type === 'go')) throw movedOn(`The plan changed ${PAGE}, so nothing was started.`);
    const def = (await kindById(db, s.kindId))?.definition;
    if (own.some((d) => d.type === 'moved' && approves(def, d.from, d.to))) throw movedOn(`The plan changed ${PAGE}, so your approval was not sent.`);
  }
  for (const mine of own)
    for (const theirs of since) {
      const part = clash(mine, theirs);
      if (part) throw movedOn(mine.type === 'answered' ? `${part} changed ${PAGE}, so your answer was not sent.` : `${part} changed ${PAGE}, so yours was not saved.`);
    }
}
