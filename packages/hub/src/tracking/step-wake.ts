/**
 * A change wakes a step's look, and a clock is only the net (Orchard
 * decision 1008, points 3 and 6). Nobody has to open a card for the hub to
 * find its step done.
 *
 * Three things wake a look. An event at the door that names things that
 * changed in the estate: the hub looks at each open step whose check looks
 * at one of them or watches it, and reads the thing again before it keeps
 * anything, because the event is only a hint. A save on this hub (an item's
 * event, a record, a page): one pass over the steps that look at this hub,
 * held back a little so the saves of one burst are one pass. And the clock:
 * the same pass every few minutes, for the change nothing told of. A step
 * that looks through a connector has that connector's own runs as its net.
 *
 * The feed's fold also counts how each step ended, once, for the hub's
 * telemetry: found by the hub, done by its person's word, not doable, or
 * taken back by the side that asked.
 */
import type { StepCheck } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { hubMeter } from '../metrics.ts';
import type { Model } from '../models/model.ts';
import { randomId } from '../crypto.ts';
import { DEFAULT_ATTEMPTS, wakeWorkers } from '../worker/jobs.ts';
import { kindById } from './kinds.ts';
import { STEP_DONE, STEP_FOUND } from './question-shape.ts';
import type { Question } from './state.ts';
import { lookAtSteps } from './step-checks.ts';
import { stateById } from './store.ts';

/** The estate's event that things changed: data `{ things }`, each the address of one, as its own system names it. */
export const THINGS_EVENT = 'vantage.things.changed';

/** How long a pass after a save waits, so the saves of one burst are one pass. */
export const SAVED_WAIT_MS = 5_000;

/** The most items one pass or one event looks at. */
const ITEMS_MAX = 200;

/** Open items that hold a step with a check; the first condition is the one the index on asking items holds. */
const ASKING = "questions <> '[]'::jsonb and class <> 'done' and jsonb_path_exists(questions, '$[*].check')";

const plain = (address: string): string => address.trim().toLowerCase().replace(/[/#]+$/, '');

/** Whether one address is the other, or sits inside it: a secret's new version names its secret, and a part of a page names its page. */
function within(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  return x === y || x.startsWith(`${y}/`) || x.startsWith(`${y}#`) || y.startsWith(`${x}/`) || y.startsWith(`${x}#`);
}

/** Whether a thing an event names is one a check looks at or watches. */
export function wakes(thing: string, check: StepCheck): boolean {
  return [...(check.watch ?? []), ...(check.url !== undefined ? [check.url] : []), ...(check.hub !== undefined ? [check.hub] : [])].some((w) => within(thing, w));
}

type Asking = { readonly id: string; readonly questions: readonly Question[] };

const asking = (db: Db, orgId: string, more = ''): Promise<Asking[]> => db.query<Asking>(`select id, questions from items where org_id = $1 and ${ASKING}${more} order by updated_at desc limit ${ITEMS_MAX}`, [orgId]);

/** What hearing an event did: the steps it named, and how many of them the hub found done. */
export interface ThingsHeard {
  readonly steps: number;
  readonly found: number;
}

/** Looks now at each open step whose check looks at or watches a thing the event names; a connector such a step names runs now. */
export async function hearThings(ctx: AppContext, orgId: string, things: readonly string[]): Promise<ThingsHeard> {
  let [steps, found] = [0, 0];
  for (const row of await asking(ctx.db, orgId)) {
    const only = new Set(row.questions.filter((q) => q.step && q.check && things.some((t) => wakes(t, q.check!))).map((q) => q.id));
    if (!only.size) continue;
    steps += only.size;
    found += await lookAt(ctx, row.id, { when: 'event', who: 'event', now: true, only });
  }
  return { steps, found };
}

/** One look at one item's steps, from the hub itself; a look that fails is logged and is none. */
async function lookAt(ctx: AppContext, itemId: string, o: Parameters<typeof lookAtSteps>[2]): Promise<number> {
  try {
    const item = await stateById(ctx.db, itemId);
    const kind = item ? await kindById(ctx.db, item.kindId) : undefined;
    if (!item || !kind) return 0;
    return (await lookAtSteps(ctx, { item, kind }, o)).found.length;
  } catch (err) {
    ctx.log.warn('step.look.failed', { itemId, when: o.when, error: err instanceof Error ? err.message : String(err) });
    return 0;
  }
}

/** One pass over the organization's steps that look at this hub: after a save, or as the clock's net. */
export async function stepPass(ctx: AppContext, orgId: string, when: 'saved' | 'net'): Promise<void> {
  let found = 0;
  const rows = await asking(ctx.db, orgId, " and jsonb_path_exists(questions, '$[*].check.hub')");
  for (const row of rows) found += await lookAt(ctx, row.id, { when, who: when, hubOnly: true });
  if (rows.length) ctx.log.info('step.pass', { orgId, when, items: rows.length, found });
}

/** Queues the organization's pass in one statement, unless one already waits; nothing when no step of it looks at this hub. Inside a save's transaction it is part of the save. */
export async function wantPass(db: Db, orgId: string, when: 'saved' | 'net'): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'step-look', $3::jsonb, now() + make_interval(secs => $4), $5, $6 where exists (select 1 from items where org_id = $2 and ${ASKING} and jsonb_path_exists(questions, '$[*].check.hub'))
     on conflict do nothing returning id`,
    [randomId(), orgId, JSON.stringify({ when }), when === 'saved' ? SAVED_WAIT_MS / 1000 : 0, DEFAULT_ATTEMPTS['step-look'], `step-look:${orgId}`],
  );
  if (rows.length) await wakeWorkers(db);
}

/** A save off the item feed (a record, a page) asks for the pass itself. Asking never fails the save that asked. */
export async function wakeSteps(ctx: AppContext, orgId: string): Promise<void> {
  try {
    await wantPass(ctx.db, orgId, 'saved');
  } catch (err) {
    ctx.log.warn('step.wake.failed', { orgId, error: (err as Error).message });
  }
}

/** The clock's net: a pass for every organization with a step that looks at this hub. */
export async function stepNet(db: Db): Promise<void> {
  for (const o of await db.query<{ org_id: string }>(`select distinct org_id from items where ${ASKING} and jsonb_path_exists(questions, '$[*].check.hub')`)) await wantPass(db, o.org_id, 'net');
}

/** How a step ended, from the event that ended it. */
const HOW = `case when e.type = 'withdrawn' then 'withdrawn' when e.data ->> 'answer' = '${STEP_FOUND}' then 'found' when e.data ->> 'answer' = '${STEP_DONE}' then 'did' else 'cannot' end`;

/** Each event that ended a step, as a row for each person the step asked: the event is read by position, and its ask by item. */
const KEEP = `insert into step_ends (position, user_id, org_id, item_id, at, how)
  select e.position, t ->> 'id', e.org_id, e.item_id, e.at, ${HOW}
    from item_events e
    join item_events a on a.item_id = e.item_id and a.type = 'asked' and a.data ->> 'id' = e.data ->> 'asked' and a.data ->> 'step' = 'true'
    cross join lateral jsonb_array_elements(a.data -> 'to') t
   where e.type in ('answered', 'withdrawn') and t ->> 'kind' = 'user'`;

/**
 * The step model (VAN-3123). Its rows say how each step ended, for the
 * friction score. Its fold also wakes the pass for each organization a
 * stretch of the feed touched, and counts the ends for the hub's
 * telemetry. A look's own event wakes nothing.
 */
export const steps: Model = {
  name: 'steps',
  version: 1,
  async fold(tx, from, to) {
    for (const o of await tx.query<{ org_id: string }>("select distinct org_id from item_events where position > $1 and position <= $2 and type <> 'checked'", [from, to])) await wantPass(tx, o.org_id, 'saved');
    const ends = await tx.query<{ position: string; how: string }>(`${KEEP} and e.position > $1 and e.position <= $2 on conflict do nothing returning position, how`, [from, to]);
    if (!ends.length) return;
    const counter = hubMeter().createCounter('vantage.step.ends', { description: 'Steps that ended, by `how`: found (the hub saw it done), did (its person said so), cannot (its person said why not), or withdrawn (the side that asked took it back).' });
    for (const [, how] of new Map(ends.map((e) => [e.position, e.how]))) counter.add(1, { how });
  },
  async rebuild(tx, at) {
    await tx.query('delete from step_ends');
    await tx.query(`${KEEP} and e.position <= $1`, [at]);
  },
};
