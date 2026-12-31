/**
 * A wait on something outside the item's own kind ended: a catalog run
 * (ORC-1019), a release or a pipeline (ship-waits.ts), or a record's ruling (VAN-3156). Each item that waited gets one
 * `waited` event saying how it ended, which the estate's broker carries to
 * whoever starts work on it (VAN-6002). One that did not end well is work
 * before it is a question (VAN-3162): an item its owner delegated to agents
 * gets the end as a note to its next run, and only an item no agent works
 * asks its owner, in plain words. An item with nobody to ask keeps it as a
 * note.
 */
import type { AppContext } from '../context.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { NEXT_ROUND, NOTE_MAX, QUESTION_MAX, type EventData } from './state.ts';
import type { HubChoice, HubQuestion } from './question-shape.ts';
import { askedOf, hubAsksOf } from './questions.ts';
import { clip } from './notices.ts';
import { parseShipTarget } from './ship-target.ts';
import { endedWords } from './waited-words.ts';
import type { Appended } from './notify-items.ts';
import { dependents, rework, tellReworked } from './worked.ts';

/** What the hub asks an item's owner when its wait did not end well and no agent works it (VAN-3147, VAN-3162): it has no view to recommend, so it marks no pick. */
export interface WaitAsk {
  readonly header: string;
  readonly why: string;
  /** What led here, in the hub's words: what the item waited on and how that ended. */
  readonly before: string;
  /** What stays stuck with no answer. */
  readonly silent: string;
  readonly choices: readonly HubChoice[];
  /** The closing sentence of the question: what is the owner's to say. */
  readonly follows: string;
  /** What the link in the question opens, such as "Its run". */
  readonly linkWord: string;
  /** The reason the question gives when its source gave none. */
  readonly noReason: string;
  /** Who the reason's words are, such as "The catalog said". */
  readonly said: string;
  /** What leads the thing it waited for, such as "It asked for". */
  readonly whatWord: string;
  /** What the item's next run is told to do with it, on an item delegated to agents (VAN-3162). */
  readonly agents: string;
}

/** The line that says no agent looked, on the owner's question. */
export const NOBODY_LOOKED = 'No agent is working on this item, so nobody has looked into why.';

/** The question an owner gets when a wait did not end well and no agent works the item: `head` says what ended and how, `link` opens it. */
export function waitQuestion(ask: WaitAsk, head: string, reason: string | undefined, link: string): HubQuestion {
  const follows = `\n\n${NOBODY_LOOKED} ${ask.follows}`;
  const words = clip(reason ?? ask.noReason, QUESTION_MAX - head.length - ask.said.length - link.length - follows.length - 8);
  const { header, why, before, silent, choices } = ask;
  return { text: `${head} ${reason ? `${ask.said}: ${words}` : words}${link}${follows}`, shape: { header, why, before, silent, choices } };
}

/** Tells one item that waited how its wait ended; one that did not end well goes to its agents first, else asks its owner what follows (VAN-3137, VAN-3162). `what` says in plain words what it waited for. `taker` is who took a request on, when the run was its work: its owner is asked, else they are, and never whoever asked for it. */
export async function tellWaiting(ctx: AppContext, orgId: string, itemId: string, data: Extract<EventData, { type: 'waited' }>, ask: WaitAsk, what?: string, taker?: string): Promise<void> {
  const told: Appended[] = [];
  await itemTransaction(ctx.db, async (tx) => {
    told.length = 0;
    const before = await stateById(tx, itemId, true);
    if (!before || before.class === 'parked' || (before.class === 'done' && !parseShipTarget(data.target))) return;
    const kind = await kindById(tx, before.kindId);
    if (!kind) return;
    const members = await membersOf(tx, orgId, kind.definition);
    const named = (x: typeof before) => namedBy(kind.definition, x, members);
    const ran = endedWords(data);
    const s = await append(tx, { orgId, itemId, before, data, actor: HUB, key: undefined, answer: `${before.key}: ${data.target} ${ran}`, named });
    // Work already done keeps the end in its history, and the session that waited hears it when it is woken: nothing is left to ask or to work out.
    if (before.class === 'done') return;
    if (data.well) {
      // An item whose every line is met may have waited on this alone.
      await rework(tx, orgId, [itemId, ...(await dependents(tx, [itemId]))], told);
      return;
    }
    const link = data.link ? ` [${ask.linkWord}](${data.link}).` : '';
    const head = `**${data.target} ${ran}.**${what ? ` ${ask.whatWord}: ${what}.` : ''}`;
    const said = (reason: string) => (data.reason ? `${ask.said}: ${reason}` : reason);
    // An agent whose session waits on it works the item too: it hears the end when it is woken, and its owner is not asked.
    if (before.delegate || before.waiter) {
      const tail = `${link}\n\n${ask.agents}`;
      const text = `${head} ${said(clip(data.reason ?? ask.noReason, NOTE_MAX - head.length - ask.said.length - tail.length - 8))}${tail}`;
      await append(tx, { orgId, itemId, before: s, data: { type: 'noted', text, to: NEXT_ROUND }, actor: HUB, key: undefined, answer: `${before.key}: told its next run`, named });
      return;
    }
    // A person reads what it waited for in plain words; the id is for the agents and the history.
    const plain = what ? `**${what} ${ran}.**` : head;
    const asked = await hubAsksOf(tx, orgId, s, taker ? [before.owner ?? { kind: 'user', id: taker }] : askedOf(kind.definition, s), waitQuestion(ask, plain, data.reason, link), named);
    if (asked === s) await append(tx, { orgId, itemId, before: s, data: { type: 'noted', text: `${head} ${said(data.reason ?? ask.noReason)}${link}` }, actor: HUB, key: undefined, answer: `${before.key}: noted`, named });
  });
  await tellReworked(ctx, told);
}
