/**
 * Every conversation starts here (ORC-0077 point 1): a chat, and a run on an
 * item, which is a conversation whose first message is its item. Where it
 * runs is decided once, in one place: on a machine its person named, else on
 * the shared host where the estate turned it on, else in the hub.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { aboutOf, STEP_OPENED } from './about.ts';
import type { AboutRef } from './contract.ts';
import { heldHost, SHARED_HOST, sharedHost } from './hosts.ts';
import { append, createConversation, enqueue, ownConversation, type ConversationRow, type Owner } from './store.ts';

/** What a person asks for when they start a conversation. */
export interface Opening {
  /** The model, for one that runs in the hub; a host's agent picks its own. */
  readonly model: string;
  /** The thing it is opened from: an item, a step of one, or a run. */
  readonly about?: AboutRef;
  /** A machine of the person's own, by the name they gave it. */
  readonly host?: string;
  readonly zone?: string;
}

/** A conversation just started, and where it came from, for the count of conversations opened. */
export interface Started {
  readonly row: ConversationRow;
  readonly from: 'host' | 'shared' | 'step' | 'item' | 'run' | 'new';
}

/** Where a new conversation runs: the machine named, which must be one its person named, else the shared host where the estate runs one, else the hub. */
async function hostFor(ctx: AppContext, o: Owner, machine: string | undefined): Promise<string | undefined> {
  if (machine !== undefined) {
    await heldHost(ctx.db, { ...o, machine });
    return machine;
  }
  return (await sharedHost(ctx.db, o.orgId)) ? SHARED_HOST : undefined;
}

/** Starts a conversation for its person, on the host it belongs on, with what it was opened from. */
export async function startConversation(ctx: AppContext, p: Principal, o: Owner, open: Opening): Promise<Started> {
  // Opened from a card: what it shows is read first, so a thing the reader may not see is refused before anything is made.
  const about = open.about ? await aboutOf(ctx, p, open.about) : undefined;
  const host = await hostFor(ctx, o, open.host);
  const row = await createConversation(ctx.db, o, open.model, host);
  // On a host it carries the item's key and title as its name there, and the item's facts in its first words; in the hub it says what it is about.
  if (about) await append(ctx.db, row.id, [{ kind: 'about', about }, { kind: 'titled', title: (host === undefined ? `About ${about.title}` : about.title).slice(0, 200) }]);
  // A step's button does the step's work, so the agent speaks first: the hub starts its turn, and the person wrote nothing (VAN-5043 point 5).
  const step = open.about !== undefined && 'item' in open.about && open.about.step === true;
  if (about && step) await enqueue(ctx.db, row.id, STEP_OPENED, { scheduled: true, ...(open.zone ? { zone: open.zone } : {}) });
  const from = open.host !== undefined ? 'host' : host !== undefined ? 'shared' : !open.about ? 'new' : 'item' in open.about ? (step ? 'step' : 'item') : 'run';
  ctx.log.info('sprout.conversation.new', { conversationId: row.id, userId: o.userId, ...(host !== undefined ? { host } : {}), ...(open.about ? { about: 'item' in open.about ? open.about.item : open.about.run } : {}), ...(step ? { started: true } : {}) });
  ctx.metrics.sproutOpened.add(1, { from });
  return { row: about ? await ownConversation(ctx.db, o, row.id) : row, from };
}
