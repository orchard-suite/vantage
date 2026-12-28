/**
 * The lock a hub agent's work puts on it (VAN-3211). While an agent the
 * hub itself started may change an item (a plan's check, a request's
 * triage, the planner on its draft, the program's sort of new work, a
 * recheck, the close of shipped work), nobody else starts, takes, edits,
 * moves, or plans it, so the agent never finishes on work that changed
 * under it, and nothing starts on work about to change. Talk on it still
 * lands, and work a builder already has is left with the builder.
 *
 * It is read, never stored: an item is locked while the agent's
 * conversation works and its host is heard from. So it lifts by itself when the agent
 * finishes, asks its person, fails, is stopped, or its host goes quiet for
 * `HOST_AWAY_MS`. A person ends it at once with Stop (sprout/lock-stop.ts).
 */
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { servedBy } from '../proving/org.ts';
import { HOST_AWAY_MS, SHARED_HOST } from '../sprout/hosts.ts';
import { readSoFar } from '../sprout/read-so-far.ts';
import { AT_WORK } from './go.ts';
import type { EventData, ItemState } from './state.ts';

/** What the agent that holds a lock is doing. */
export type LockedFor = 'check' | 'triage' | 'plan' | 'sort' | 'recheck' | 'shipped';

export interface Lock {
  readonly why: LockedFor;
  /** The agent's conversation, which a stop ends. */
  readonly conversation: string;
  /** Whose conversation it is. */
  readonly userId: string;
  /** The job run it is, when a job started it. */
  readonly run: string | null;
  /** The plan the agent reads, when it reads one. */
  readonly planId: string | null;
}

/** An agent of the hub's at work now, with what it was handed. */
interface LiveAgent {
  readonly id: string;
  readonly user_id: string;
  readonly works: string | null;
  readonly item_id: string | null;
  readonly run: string | null;
  readonly on: string | null;
  readonly cause: { readonly plan?: { readonly plan: string; readonly look: string }; readonly released?: { readonly items: readonly { readonly key: string }[] }; readonly keys?: readonly string[] } | null;
}

/** The hub's agents at work that were handed work, on a host the hub hears from. One small read when there are none, which is nearly always. */
async function agentsAtWork(db: Db, orgId: string): Promise<LiveAgent[]> {
  return db.query<LiveAgent>(
    `with live as (
       select w.id from sprout_conversation_rows w where w.org_id = $1 and w.state = 'working' and (w.works = 'refresh' or w.job_run is not null)
       union select q.conversation_id from sprout_queue q where q.state = 'queued')
     select c.id, c.user_id, c.works, c.item_id, c.job_run as run, j.trigger ->> 'on' as on, f.cause
       from live join sprout_conversation_rows c on c.id = live.id
       left join job_fires f on f.org_id = c.org_id and f.run = c.job_run left join job_installs j on j.id = f.install_id
      where c.org_id = $1 and (c.works = 'refresh' or c.job_run is not null) and c.state <> 'waiting' and c.settled_at is null and c.hidden_at is null
        and (exists (select 1 from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host and s.seen_at >= now() - make_interval(secs => $2::double precision / 1000))
             or exists (select 1 from sprout_shared_hosts g where c.host = $3 and ${servedBy('c.org_id', 'g.org_id')} and g.seen_at >= now() - make_interval(secs => $2::double precision / 1000)))
      order by c.created_at`,
    [orgId, HOST_AWAY_MS, SHARED_HOST],
  );
}

const JOBS: Readonly<Record<string, LockedFor>> = { triage: 'triage', plan: 'plan', item: 'sort', stale: 'recheck', released: 'shipped' };

/** What one agent holds: a plan, by id or key, or items by key; nothing for one that changes no work it was handed. */
function handed(a: LiveAgent): { readonly why: LockedFor; readonly planId?: string; readonly plan?: string; readonly keys?: readonly string[] } | undefined {
  if (a.works === 'refresh') return a.item_id ? { why: 'check', planId: a.item_id } : undefined;
  const why = a.on ? JOBS[a.on] : undefined;
  if (!why || !a.cause) return undefined;
  // A plan that stopped moving is only read for what holds it; a draft is given its waits.
  if (a.cause.plan) return a.cause.plan.look === 'waits' ? { why, plan: a.cause.plan.plan } : undefined;
  const keys = a.cause.released?.items.map((x) => x.key) ?? a.cause.keys ?? [];
  return keys.length ? { why, keys } : undefined;
}

interface Row {
  readonly id: string;
  readonly key: string;
  readonly plan_id: string | null;
  readonly plan_key: string | null;
  readonly busy: boolean;
  readonly triaged: boolean;
}

/**
 * The lock on each of these items, by id; none for one that is free. A
 * plan is locked with its open work. A request is triage's only while it
 * still sits with it, so one it has sorted is free at once.
 */
export async function locksOf(db: Db, orgId: string, itemIds: readonly string[]): Promise<Map<string, Lock>> {
  const out = new Map<string, Lock>();
  if (!itemIds.length) return out;
  const agents = (await agentsAtWork(db, orgId)).flatMap((a) => {
    const h = handed(a);
    return h ? [{ a, h }] : [];
  });
  if (!agents.length) return out;
  const rows = await db.query<Row>(
    `select g.id, g.key, g.plan_id, p.key as plan_key,
            (g.holders <> '[]'::jsonb or (g.claim_until > now() and not (coalesce(g.claim_run, '') = any($3::text[]))) or ${AT_WORK}) as busy,
            exists (select 1 from item_kinds k, jsonb_array_elements(k.definition -> 'states') s where k.id = g.kind_id and s ->> 'id' = g.state and s ->> 'job' = 'triage') as triaged
       from items g left join items p on p.id = g.plan_id
      where g.org_id = $1 and g.id = any($2::text[]) and g.class not in ('done', 'parked')`,
    [orgId, [...new Set(itemIds)], agents.flatMap(({ a }) => (a.run ? [a.run] : []))],
  );
  for (const r of rows) {
    for (const { a, h } of agents) {
      const plan = (h.planId !== undefined && (h.planId === r.id || h.planId === r.plan_id)) || (h.plan !== undefined && (h.plan === r.key || h.plan === r.plan_key));
      const itself = h.planId === r.id || h.plan === r.key;
      if (!plan && !h.keys?.includes(r.key)) continue;
      if (!itself && r.busy) continue;
      if (h.why === 'triage' && !r.triaged) continue;
      out.set(r.id, { why: h.why, conversation: a.id, userId: a.user_id, run: a.run, planId: plan ? (itself ? r.id : r.plan_id) : null });
      break;
    }
  }
  return out;
}

export const lockOf = async (db: Db, orgId: string, itemId: string): Promise<Lock | undefined> => (await locksOf(db, orgId, [itemId])).get(itemId);

/** How far a plan's check has come: how many of its open items it has read. */
export async function checkedSoFar(db: Db, l: Lock): Promise<{ readonly read: number; readonly of: number } | undefined> {
  if (l.why !== 'check' || !l.planId) return undefined;
  const keys = (await db.query<{ key: string }>("select key from items where plan_id = $1 and class not in ('done', 'parked')", [l.planId])).map((r) => r.key);
  return { read: await readSoFar(db, { id: l.conversation }, keys), of: keys.length };
}

const DOING: Readonly<Record<LockedFor, string>> = {
  check: 'its plan is checked',
  triage: 'the agent sorts it',
  plan: 'an agent works out what its plan waits on',
  sort: 'an agent finds its place in its program',
  recheck: 'an agent checks that it still holds',
  shipped: 'an agent checks what of it shipped',
};

/** Why an item is locked, in one short sentence. */
export const lockedWhile = (l: Lock, itself: boolean): string => `Locked while ${itself ? (l.why === 'plan' ? 'an agent works out what its work waits on' : 'it is checked') : DOING[l.why]}.`;

/** What a locked item's page says under why: how far the agent is, and what still lands. */
export async function lockSays(db: Db, l: Lock): Promise<string> {
  const so = await checkedSoFar(db, l);
  return `${so ? `${so.read} of ${so.of} checked. ` : ''}You can still leave a note.`;
}

/** The changes a lock refuses: every one that starts, takes, edits, moves, or plans the item. Talk, a proof, and a let go still land. */
const HELD: ReadonlySet<EventData['type']> = new Set<EventData['type']>([
  'changed', 'moved', 'rechecked', 'stood', 'ticked', 'unticked', 'rekinded', 'relocated', 'graded', 'claimed', 'held', 'discarded', 'placed', 'tagged', 'planned', 'linked', 'unlinked', 'split', 'merged', 'assigned', 'delegated', 'scoped', 'go', 'go-off',
]);

/** Whether the caller is the agent that holds the lock: its job's run, its conversation, or its session on its person's machine. */
async function holdsIt(db: Db, p: Principal, l: Lock): Promise<boolean> {
  if (!isAgent(p)) return false;
  const run = runOf(p);
  if (l.run !== null && l.run === run) return true;
  if (p.conversation === l.conversation) return true;
  return (await maybe(db, "select 1 as x from runs r join sprout_hosted h on h.conversation_id = $3 where r.org_id = $1 and r.id = $2 and h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session')", [p.orgId, run, l.conversation])) !== undefined;
}

/** The refusal of a change to a locked item: why it is locked, how far the agent is, what still lands, and how a person ends it. */
export async function lockRefusal(db: Db, key: string, l: Lock, itself: boolean): Promise<HttpError> {
  return new HttpError(409, `${key} is ${lockedWhile(l, itself).replace(/^L/, 'l')} ${await lockSays(db, l)} It is free the moment the agent ends; a person ends it now with Stop on its page (DELETE /api/v1/items/${key}/lock)`);
}

interface Change {
  readonly id: string;
  readonly data: EventData;
}

/** Whether the write takes a plan that runs out of running, which its own check never stands in the way of. */
const stopsPlan = (s: ItemState | undefined, events: readonly Change[]): boolean => s?.class === 'in-progress' && events.every((e) => e.id !== s.id || !HELD.has(e.data.type) || (e.data.type === 'moved' && e.data.class !== 'in-progress' && e.data.class !== 'done'));

/** Whether the write only says a plan was checked today, which is how its check ends when nothing needs to change. */
const saysChecked = (events: readonly Change[]): boolean => events.every((e) => e.data.type === 'changed' && Object.keys(e.data).every((k) => k === 'type' || k === 'labels') && Object.keys(e.data.labels ?? {}).join() === 'checked');

/**
 * Refuses a write that changes locked work, whoever makes it but the agent
 * that holds it. An item that joins or leaves a locked plan is refused as a
 * change to the plan. A connector and a module write what happened
 * elsewhere, so a lock never holds theirs.
 */
export async function refuseLockedWork(tx: Db, p: Principal, own: ItemState | undefined, events: readonly Change[]): Promise<void> {
  if (p.mirror || p.importing || p.module) return;
  const touched = new Set<string>();
  for (const { id, data } of events) {
    if (!HELD.has(data.type)) continue;
    // Placing an item ranks its neighbours again, which changes nothing about them.
    if (data.type === 'placed' && id !== own?.id) continue;
    touched.add(id);
    if (data.type === 'planned' && data.plan) touched.add(data.plan.id);
  }
  if (own?.plan && events.some((e) => e.id === own.id && e.data.type === 'planned')) touched.add(own.plan.id);
  if (!touched.size) return;
  const locks = await locksOf(tx, p.orgId, [...touched]);
  for (const [id, l] of locks) {
    if (l.planId === id && id === own?.id && stopsPlan(own, events)) continue;
    if (await holdsIt(tx, p, l)) continue;
    if (l.why === 'check' && l.planId === id && isAgent(p) && p.userId === l.userId && saysChecked(events)) continue;
    const key = id === own?.id ? own.key : (await maybe<{ key: string }>(tx, 'select key from items where id = $1', [id]))!.key;
    throw await lockRefusal(tx, key, l, l.planId === id);
  }
}

/** Refuses to start a locked item. */
export async function requireFree(db: Db, p: Principal, s: Pick<ItemState, 'id' | 'key'>): Promise<void> {
  const l = await lockOf(db, p.orgId, s.id);
  if (l) throw await lockRefusal(db, s.key, l, l.planId === s.id);
}
