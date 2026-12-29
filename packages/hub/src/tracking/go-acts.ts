/**
 * What the check does to an item with a go, once it has worked its group
 * out (go-check.ts): it asks the person who started an item that stopped
 * twice, takes back the go of one they let go, nudges a run that went
 * quiet, and names the machine the work starts on.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { enqueue } from '../worker/jobs.ts';
import { hostsOf } from '../sprout/hosts.ts';
import { itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { hubAsksOf } from './questions.ts';
import { spentQuestion, stoppedQuestion } from './hub-questions.ts';
import { stopsOf } from './stop-words.ts';
import { put } from './write.ts';
import { keepGo, takeGo } from './go-give.ts';
import { fromOf, NUDGE_MINUTES } from './go.ts';
import type { Seat } from './wake-shape.ts';

/** An item with a go, as these acts name it. */
interface Stopped {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  /** The run that last claimed it. */
  readonly run: string | null;
}

const named = (g: Pick<Stopped, 'key' | 'title'>): string => `${g.key} (${g.title})`;

/** Asks the person who started it, on the item that stopped, whether to try it again or let it go: the question holds that item alone. Answers the question's id. `within` names the running plan it is a piece of. One whose runs spent their budget is asked about that. */
export async function askStopped(tx: Db, orgId: string, by: string, within: string | undefined, g: Stopped & { readonly spent?: number }, tries: number, host: boolean): Promise<string | undefined> {
  const goal = await stateById(tx, g.id, true);
  const kind = goal && (await kindById(tx, goal.kindId));
  if (!goal || !kind) return undefined;
  const members = await membersOf(tx, orgId, kind.definition);
  const question = g.spent === undefined ? stoppedQuestion(within, named(g), tries, await stopsOf(tx, g.id, tries), host) : spentQuestion(named(g), g.spent);
  const after = await hubAsksOf(tx, orgId, goal, [{ kind: 'user', id: by }], question, (x) => namedBy(kind.definition, x, members));
  return after.questions.find((q) => !goal.questions.some((o) => o.id === q.id))?.id;
}

/**
 * Takes back the go of an item its person let go, as that person: their
 * answer is their word. One in a running plan leaves the plan as well. The
 * item itself stays as it stands, for its person to place.
 */
export async function letGo(ctx: AppContext, owner: Principal, g: Stopped, plan: boolean): Promise<void> {
  try {
    if (plan) await put(ctx, owner, { item: g.key, plan: null }, undefined);
    await itemTransaction(ctx.db, (tx) => takeGo(tx, owner.orgId, g.id, 'You let it go.', { userId: owner.userId, kind: 'person', agentId: null, surface: 'system' }));
  } catch (err) {
    ctx.log.warn('go.let-go.failed', { goal: g.key, error: err as Error });
    await itemTransaction(ctx.db, (tx) => keepGo(tx, owner.orgId, g.id, { paused: true }, HUB));
  }
}

/**
 * Nudges the run of an item that went quiet: a note addressed to that run,
 * which it hears on its next beat, and one look back at the item once
 * `NUDGE_MINUTES` pass, queued by the event that said it went quiet.
 */
export async function nudge(tx: Db, orgId: string, g: Stopped, position: string): Promise<void> {
  if (g.run) {
    const goal = await stateById(tx, g.id, true);
    const kind = goal && (await kindById(tx, goal.kindId));
    if (goal && kind) {
      const members = await membersOf(tx, orgId, kind.definition);
      await append(tx, { orgId, itemId: goal.id, before: goal, data: { type: 'noted', text: 'A person started this, and it waits on you. Carry on, or say what stops you.', to: g.run }, actor: HUB, key: undefined, answer: `${goal.key}: nudged its run`, named: (x) => namedBy(kind.definition, x, members) });
    }
  }
  await enqueue(tx, { orgId, kind: 'go-pass', payload: { goal: g.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `go-nudge:${g.id}:${position}` });
}

/** The machine the hub starts work on: the one its person started it from when they named that a host, else the first they named; none when they named none. */
export async function machineOf(ctx: AppContext, orgId: string, from: string | undefined, p: Pick<Principal, 'orgId' | 'userId'>): Promise<string | undefined> {
  const hosts = await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId });
  if (!hosts.length) return undefined;
  const at = fromOf(from);
  const run = at && 'run' in at ? await maybe<{ seat: Seat | null }>(ctx.db, 'select seat from runs where org_id = $1 and id = $2', [orgId, at.run]) : undefined;
  return (hosts.find((h) => h.machine === run?.seat?.machine) ?? hosts[0])!.machine;
}
