/**
 * What a reply on a desk's ticket does beside its words (VAN-3094 point 9):
 * it sets the ticket's next step, and a ticket nobody has becomes the one's
 * who answered it. So no ticket is left with an answer and nobody to go on
 * with it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { whenText } from '../day.ts';
import type { Db } from '../db/db.ts';
import { badRequest, forbidden } from '../http.ts';
import type { Found } from '../tracking/access.ts';
import { checkedStep, type NextStep } from '../tracking/next-step.ts';
import { ownership } from '../tracking/ownership.ts';
import { typeNamed } from '../tracking/request-types.ts';
import { isRequest } from '../tracking/risk.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import { ownPick } from './picks.ts';
import { desksOf, works } from './roster.ts';
import { chaseAt } from './playbook/answers.ts';

/** What the desk does next, as a reply says it: a wait with no time takes the desk's usual one. */
export interface Then {
  readonly what: NextStep['what'];
  readonly at?: string | undefined;
}

/** What goes into the log beside a note, and what the writer is told of it. */
export interface Beside {
  readonly events: readonly { readonly id: string; readonly data: EventData }[];
  readonly said: string;
  /** What the same write keeps of it. */
  readonly keep?: (tx: Db) => Promise<unknown>;
}

const NONE = (): Beside => ({ events: [], said: '' });

export async function replied(ctx: AppContext, p: Principal, f: Found, say: { readonly then: Then | undefined; /** Whoever asked reads the note. */ readonly toAsker: boolean }): Promise<(s: ItemState) => Beside> {
  if (!isRequest(f.kind.definition) || f.publicly || (!say.then && !say.toAsker)) {
    if (say.then) throw badRequest(`${f.item.key} is no ticket of a service desk you work; leave then out`);
    return NONE;
  }
  const desk = (await desksOf(ctx.db, p)).some((d) => d.id === f.item.workspaceId && works(d));
  if (say.then && !desk) throw forbidden(`only the people who work the desk of ${f.item.key}'s space say what it does next; leave then out`);
  if (!desk) return NONE;
  if (say.then && (f.item.class === 'done' || f.item.class === 'parked')) throw badRequest(`${f.item.key} is closed, so it has no next step; leave then out`);
  if (say.then?.what === 'write' && !say.then.at) throw badRequest('then.at says when you write again');
  const now = Date.now();
  const step = say.then && checkedStep(say.then.what, say.then.at ?? new Date(await chaseAt(ctx.db, p.orgId, f.item.workspaceId, f.item.labels['priority'], now, typeNamed(f.kind.definition, f.item.labels['type'])?.followUp)).toISOString(), now);
  const me = { kind: 'user' as const, id: p.userId };
  const pick = say.toAsker ? await ownPick(ctx, p, f, me) : undefined;
  return (s) => {
    const takes = say.toAsker && !isAgent(p) && !s.owner ? ownership(s, me, undefined, undefined).events : [];
    return {
      ...(takes.length && pick ? { keep: (tx: Db) => pick(tx, s) } : {}),
      events: [...takes, ...(step ? [{ id: s.id, data: { type: 'next' as const, step } }] : [])],
      said: `${takes.length ? ', and it is yours' : ''}${step ? (step.what === 'write' ? `; you write again by ${whenText(step.at)}` : `; it waits for whoever asked until ${whenText(step.at)}`) : ''}`,
    };
  };
}
