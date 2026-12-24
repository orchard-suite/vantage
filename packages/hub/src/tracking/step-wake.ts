/**
 * A change wakes a step's look, and a clock is only the net (Orchard
 * decision 1008, points 3 and 6). Nobody has to open a card for the hub to
 * find its step done.
 *
 * Three things wake a look. A report at the door that names things that
 * changed in the estate. Where the hub can read the thing a step looks at
 * (this hub, the catalog, a connector), it reads it again before it keeps
 * anything, because the report is only a hint. Where it cannot (a step no
 * machine can see, or one only a tool that reads as its person can), it
 * keeps the report on the step's row, so its person never presses from
 * memory, and tells the side that asked to try now: the run at work hears
 * a note, and the session that waits is woken with its wait still held.
 * A save on this hub (an item's event, a record, a page): one pass over
 * the steps that look at this hub, held back a little so the saves of one
 * burst are one pass. And the clock: one pass every few minutes over the
 * steps that look at this hub or the catalog, for the change nothing told
 * of. A step that looks through a connector has that connector's own runs
 * as its net.
 *
 * The feed's fold also counts how each step ended, once, for the hub's
 * telemetry: found (and by which sight, and what woke the look), done by
 * its person's word, not doable, or taken back by the side that asked.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { hubMeter } from '../metrics.ts';
import type { Model } from '../models/model.ts';
import { randomId } from '../crypto.ts';
import { DEFAULT_ATTEMPTS, wakeWorkers } from '../worker/jobs.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { claimHolds } from './liveness.ts';
import { headOf, STEP_DONE, STEP_FOUND, STEP_NOT_NEEDED } from './question-shape.ts';
import type { ItemState, Question } from './state.ts';
import { lookAtSteps } from './step-checks.ts';
import { append, HUB, stateById, type AppendInput } from './store.ts';
import { thingName } from './event-text.ts';
import { folds, noteWake } from './wake-outcome.ts';
import { WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';

/** The estate's event that things changed: data `{ things }`, each the address of one, as its own system names it. */
export const THINGS_EVENT = 'vantage.things.changed';

/** The catalog's event that things it keeps changed: data `{ entities }`, each as `kind/key`. */
export const ENTITIES_EVENT = 'orrery.entities.changed';

/** A thing the catalog keeps, as an address a step watches: its kind and key. */
export const catalogThing = (entity: string): string => `catalog:${entity}`;

/** How long a pass after a save waits, so the saves of one burst are one pass. */
export const SAVED_WAIT_MS = 5_000;

/** The most items one pass or one event looks at. */
const ITEMS_MAX = 200;

/** Open items that hold a step with a check or a watch; the first condition is the one the index on asking items holds. */
const ASKING = "questions <> '[]'::jsonb and class <> 'done' and jsonb_path_exists(questions, '$[*] ? (exists(@.check) || exists(@.watch))')";

/** Steps a pass reads with no report: one that looks at this hub, and for the clock's net one that looks at the catalog too. */
const READS = { saved: "jsonb_path_exists(questions, '$[*].check.hub')", net: "jsonb_path_exists(questions, '$[*].check ? (exists(@.hub) || exists(@.catalog))')" } as const;

/** An address as two systems would both write it: no escapes, one case, no trailing edge. */
function plain(address: string): string {
  const trimmed = address.trim();
  let read = trimmed;
  try {
    read = decodeURIComponent(trimmed);
  } catch {
    // Not an escaped address: it is read as written.
  }
  return read.toLowerCase().replace(/[/#?]+$/, '');
}

const EDGES = ['/', '#', '?'] as const;
const inside = (x: string, y: string): boolean => EDGES.some((edge) => x.startsWith(`${y}${edge}`));

/** Whether one address is the other, or sits inside it: a secret's new version names its secret, a part of a page names its page, and a setting under one label names its setting. */
function within(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  return x === y || inside(x, y) || inside(y, x);
}

/** Whether a thing a report names is one a step looks at or watches. */
export function wakes(thing: string, q: Pick<Question, 'check' | 'watch'>): boolean {
  const c = q.check;
  return [...(q.watch ?? []), ...(c?.watch ?? []), ...(c?.hub !== undefined ? [c.hub] : []), ...(c?.catalog !== undefined ? [catalogThing(c.catalog)] : [])].some((w) => within(thing, w));
}

type Asking = { readonly id: string; readonly questions: readonly Question[] };

const asking = (db: Db, orgId: string, more = ''): Promise<Asking[]> => db.query<Asking>(`select id, questions from items where org_id = $1 and ${ASKING}${more} order by updated_at desc limit ${ITEMS_MAX}`, [orgId]);

/** What hearing a report did: the steps it named, how many of them the hub found done, and how many it could only keep the report on. */
export interface ThingsHeard {
  readonly steps: number;
  readonly found: number;
  readonly kept: number;
}

/** Who reported a change: the app's name, as the step's row shows it, and the report's own id. */
export interface Reporter {
  readonly by: string;
  readonly event?: string;
}

/** A step a report names that the hub cannot read: the step, and the thing that changed. */
interface Unread {
  readonly id: string;
  readonly thing: string;
}

/**
 * Hears that things changed. Each open step that looks at or watches one
 * is looked at now where the hub can read it, and a connector such a step
 * names runs now. Where the hub cannot read it, the report is kept on the
 * step and the side that asked is told to try.
 */
export async function hearThings(ctx: AppContext, orgId: string, things: readonly string[], from: Reporter): Promise<ThingsHeard> {
  let [steps, found, kept] = [0, 0, 0];
  for (const row of await asking(ctx.db, orgId)) {
    const only = new Set<string>();
    const unread: Unread[] = [];
    for (const q of row.questions) {
      const thing = q.step ? things.find((t) => wakes(t, q)) : undefined;
      if (thing === undefined) continue;
      if (q.check && (q.check.hub !== undefined || q.check.catalog !== undefined || q.check.connector !== undefined)) only.add(q.id);
      else unread.push({ id: q.id, thing });
    }
    steps += only.size + unread.length;
    if (only.size) found += await lookAt(ctx, row.id, { when: 'event', who: 'event', now: true, only });
    if (unread.length) kept += await keepHeard(ctx, row.id, unread, from);
  }
  return { steps, found, kept };
}

/** What the side that asked is told when a thing its step watches changed where the hub cannot read it. */
export function tryWords(key: string, heard: readonly { readonly title: string; readonly thing: string }[], by: string): string {
  const each = heard.map((h) => `"${h.title}" (${thingName(h.thing)})`).join(', ');
  const first = heard[0]!.title;
  return `Vantage: ${by} reported a change to what ${heard.length === 1 ? 'a step' : 'steps'} you asked for on ${key} ${heard.length === 1 ? 'watches' : 'watch'}: ${each}. The hub cannot read it there. Try now what each step is for. One that works, end yourself, in the words of what you saw: {"item": "${key}", "withdraw": {"question": "${first}", "note": "<what you tried and what it showed, as one sentence>", "done": true}}. One that does not, leave open and stop: you are told again at the next report, or when your person answers.`;
}

/**
 * Tells the side that asked, where it is. The run that holds the item
 * hears a note on its next beat. With none, the session that waits is
 * woken with the words, and its wait holds: it still hears the answer.
 * Answers whether anyone was told.
 */
export async function tellAsker(tx: Db, s: ItemState, named: AppendInput['named'], words: string, did: { readonly told: string; readonly woke: string }): Promise<boolean> {
  if (s.claim?.agentId && (await claimHolds(tx, s.orgId, s.claim))) {
    await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'noted', text: words, to: s.claim.run }, actor: HUB, key: undefined, answer: `${s.key}: ${did.told}`, named });
    return true;
  }
  if (!s.waiter || (await folds(tx, { orgId: s.orgId, itemId: s.id, run: s.waiter.run }))) return false;
  const w = s.waiter;
  const seat = (await maybe<{ seat: Seat | null }>(tx, 'select seat from runs where org_id = $1 and id = $2', [s.orgId, w.run]))?.seat ?? undefined;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'woke', run: w.run, agentId: w.agentId, userId: w.userId, session: seat?.session ?? w.run, ...(seat ? { seat } : {}), until, words, hint: true }, actor: HUB, key: undefined, answer: `${s.key}: ${did.woke}`, named });
  await noteWake(tx, { orgId: s.orgId, itemId: s.id, key: s.key, run: w.run, userId: w.userId, seat, until });
  return true;
}

/** Keeps a report on each step it names, once for each report, and tells the side that asked. Answers how many it kept. */
async function keepHeard(ctx: AppContext, itemId: string, unread: readonly Unread[], from: Reporter): Promise<number> {
  try {
    return await itemTransaction(ctx.db, async (tx) => {
      let s = await stateById(tx, itemId, true);
      const kind = s ? await kindById(tx, s.kindId) : undefined;
      if (!s || !kind || s.discarded || s.class === 'done') return 0;
      const members = await membersOf(tx, s.orgId, kind.definition);
      const named = (x: ItemState) => namedBy(kind.definition, x, members);
      const heard: { readonly title: string; readonly thing: string }[] = [];
      for (const u of unread) {
        const q = s.questions.find((x) => x.id === u.id);
        if (!q || (from.event !== undefined && q.heard?.event === from.event)) continue;
        s = await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'heard', asked: q.id, thing: u.thing, by: from.by, ...(from.event !== undefined ? { event: from.event } : {}) }, actor: HUB, key: undefined, answer: `${s.key}: heard that ${thingName(u.thing)}, which its step watches, changed`, named });
        heard.push({ title: headOf(q.text), thing: u.thing });
      }
      if (!heard.length) return 0;
      await tellAsker(tx, s, named, tryWords(s.key, heard, from.by), { told: 'told its agent a thing its step watches changed', woke: 'a thing its step watches changed, and the session that waits tries it now' });
      return heard.length;
    });
  } catch (err) {
    ctx.log.warn('step.heard.failed', { itemId, error: err instanceof Error ? err.message : String(err) });
    return 0;
  }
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

/** One pass over the organization's steps the hub reads with no report: after a save, those that look at this hub; as the clock's net, those that look at the catalog too. */
export async function stepPass(ctx: AppContext, orgId: string, when: 'saved' | 'net'): Promise<void> {
  let found = 0;
  const rows = await asking(ctx.db, orgId, ` and ${READS[when]}`);
  for (const row of rows) found += await lookAt(ctx, row.id, { when, who: when, places: when === 'saved' ? 'hub' : 'read' });
  if (rows.length) ctx.log.info('step.pass', { orgId, when, items: rows.length, found });
}

/** Queues the organization's pass in one statement, unless one already waits; nothing when no step of it is one the pass reads. Inside a save's transaction it is part of the save. */
export async function wantPass(db: Db, orgId: string, when: 'saved' | 'net'): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'step-look', $3::jsonb, now() + make_interval(secs => $4), $5, $6 where exists (select 1 from items where org_id = $2 and ${ASKING} and ${READS[when]})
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

/** The clock's net: a pass for every organization with a step that looks at this hub or the catalog. */
export async function stepNet(db: Db): Promise<void> {
  for (const o of await db.query<{ org_id: string }>(`select distinct org_id from items where ${ASKING} and ${READS.net}`)) await wantPass(db, o.org_id, 'net');
}

/** How a step ended, from the event that ended it: the hub saw it done, the side that asked tried it and saw it done, its person said so, said it was not needed, or said why not, or it was taken back. */
const HOW = `case when e.type = 'withdrawn' then 'withdrawn' when e.data ->> 'answer' = '${STEP_FOUND}' then case when e.data ->> 'via' = 'agent' then 'tried' else 'found' end when e.data ->> 'answer' = '${STEP_DONE}' then 'did' when e.data ->> 'answer' = '${STEP_NOT_NEEDED}' then 'not-needed' else 'cannot' end`;

const SEEN = `e.type = 'answered' and e.data ->> 'answer' = '${STEP_FOUND}'`;

/** Each event that ended a step, as a row for each person the step asked: the event is read by position, and its ask by item. A step seen done keeps the sight that saw it and what woke the look. */
const KEEP = `insert into step_ends (position, user_id, org_id, item_id, at, how, via, woke)
  select e.position, t ->> 'id', e.org_id, e.item_id, e.at, ${HOW}, case when ${SEEN} then e.data ->> 'via' end, case when ${SEEN} then e.data ->> 'when' end
    from item_events e
    join item_events a on a.item_id = e.item_id and a.type = 'asked' and a.data ->> 'id' = e.data ->> 'asked' and a.data ->> 'step' = 'true'
    cross join lateral jsonb_array_elements(a.data -> 'to') t
   where e.type in ('answered', 'withdrawn') and t ->> 'kind' = 'user'`;

/**
 * The step model (VAN-3123). Its rows say how each step ended, for the
 * friction score. Its fold also wakes the pass for each organization a
 * stretch of the feed touched, and counts the ends and the reports kept
 * for the hub's telemetry. A look's own event wakes nothing.
 */
export const steps: Model = {
  name: 'steps',
  version: 2,
  async fold(tx, from, to) {
    for (const o of await tx.query<{ org_id: string }>("select distinct org_id from item_events where position > $1 and position <= $2 and type not in ('checked', 'heard')", [from, to])) await wantPass(tx, o.org_id, 'saved');
    const [heard] = await tx.query<{ n: number }>("select count(*)::int as n from item_events where position > $1 and position <= $2 and type = 'heard'", [from, to]);
    if (heard?.n) hubMeter().createCounter('vantage.step.reports', { description: 'Reports the hub kept on a step it cannot read: a thing the step watches changed, its row says so, and the side that asked is told to try.' }).add(heard.n);
    const ends = await tx.query<{ position: string; how: string; via: string | null; woke: string | null }>(`${KEEP} and e.position > $1 and e.position <= $2 on conflict do nothing returning position, how, via, woke`, [from, to]);
    if (!ends.length) return;
    const counter = hubMeter().createCounter('vantage.step.ends', { description: 'Steps that ended, by `how`: found (the hub saw it done), tried (the side that asked tried it and saw it done), did (its person said so), not-needed (its person ended it as not needed, a miss against whoever wrote it), cannot (its person said why not), or withdrawn (the side that asked took it back). One seen done also says `via` (hub, catalog, connector, agent) and `woke`, what woke the look (event, saved, net, opened, asked, made, run).' });
    for (const e of new Map(ends.map((x) => [x.position, x])).values()) counter.add(1, { how: e.how, ...(e.via ? { via: e.via } : {}), ...(e.woke ? { woke: e.woke } : {}) });
  },
  async rebuild(tx, at) {
    await tx.query('delete from step_ends');
    await tx.query(`${KEEP} and e.position <= $1`, [at]);
  },
};
