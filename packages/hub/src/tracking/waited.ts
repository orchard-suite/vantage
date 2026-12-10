/**
 * A wait on something outside the item's own kind ended: a catalog run
 * (ORC-1019) or a record's ruling (VAN-3156). Each item that waited gets one
 * `waited` event saying how it ended, which the estate's broker carries to
 * whoever starts work on it (VAN-6002). One that did not end well goes to
 * the item's owner as a question, with the reason and a link; an item with
 * nobody to ask keeps it as a note.
 */
import type { AppContext } from '../context.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { QUESTION_MAX, type EventData } from './state.ts';
import { hubAsks } from './questions.ts';
import { clip } from './notices.ts';
import { endedWords } from './waited-words.ts';

/** What the hub asks an item's owner when its wait did not end well (VAN-3147): it has no view to recommend, so it marks no pick. */
export interface WaitAsk {
  readonly header: string;
  readonly why: string;
  readonly choices: readonly { readonly label: string; readonly line: string }[];
  /** The closing sentence of the question: what is the owner's to say. */
  readonly follows: string;
  /** What the link in the question opens, such as "Its run". */
  readonly linkWord: string;
  /** The reason the question gives when its source gave none. */
  readonly noReason: string;
}

/** Tells one item that waited how its wait ended; one that did not end well asks the item's owner what follows (VAN-3137). */
export async function tellWaiting(ctx: AppContext, orgId: string, itemId: string, data: Extract<EventData, { type: 'waited' }>, ask: WaitAsk): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    const before = await stateById(tx, itemId, true);
    if (!before || before.class === 'done' || before.class === 'parked') return;
    const kind = await kindById(tx, before.kindId);
    if (!kind) return;
    const members = await membersOf(tx, orgId, kind.definition);
    const named = (x: typeof before) => namedBy(kind.definition, x, members);
    const ran = endedWords(data);
    const s = await append(tx, { orgId, itemId, before, data, actor: HUB, key: undefined, answer: `${before.key}: ${data.target} ${ran}`, named });
    if (data.well) return;
    const link = data.link ? ` [${ask.linkWord}](${data.link}).` : '';
    const follows = `\n\n${ask.follows}`;
    const reason = clip(data.reason ?? ask.noReason, QUESTION_MAX - data.target.length - ran.length - link.length - follows.length - 8);
    const { header, why, choices } = ask;
    const asked = await hubAsks(tx, orgId, s, kind.definition, `**${data.target} ${ran}.** ${reason}${link}${follows}`, named, { header, why, choices });
    if (asked === s) await append(tx, { orgId, itemId, before: s, data: { type: 'noted', text: `**${data.target} ${ran}.** ${data.reason ?? ask.noReason}${link}` }, actor: HUB, key: undefined, answer: `${before.key}: noted`, named });
  });
}
