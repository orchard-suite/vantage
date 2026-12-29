/**
 * The hub fires routines (VAN-3054); the agent's runtime runs them. A job
 * reads the item events since its bookmark, matches each to the routines
 * in force, and for each run the routine's order rule makes, keeps a
 * fire and puts one event on the broker naming the routine, its items,
 * and the run id the runtime works them under (VAN-6002). A schedule fires
 * on its minute. A routine whose agent, or itself, is at its budget holds
 * back, keeps why, and tells the people who answer for it. One whose
 * person may not start builders in an item's space holds back on that
 * item, as does one a person who may not handed it to (VAN-2045). An event the
 * routine's own agent made never fires it, so a routine never feeds itself.
 * A routine that stamps a plan (VAN-0007) runs no agent: the hub makes the
 * copy itself, as the routine's agent under the fire's run, and notes on it
 * which routine made it.
 */
import { kindNamed } from './kinds.ts';
import { memberTeams } from '../auth/identity.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal, SystemRole } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { toOutbox } from '../events/outbox.ts';
import { enqueue } from '../worker/jobs.ts';
import { agentLabels } from '../auth/agents.ts';
import { cronMatches } from '../worker/cron.ts';
import { compileQuery } from './query-compile.ts';
import { find } from './read.ts';
import { reachOf } from './access.ts';
import { covering, inForce, standingById, type Standing } from './standing.ts';
import { HANDOUT_RULES, liveRoutines, ROUTINES, routineById, routinesKey, type Routine } from './routine.ts';
import { heldBySpace } from './space-budget.ts';
import { reached, tellReached } from './budget.ts';
import type { EventData, EventType } from './state.ts';
import { feedBound } from './feed.ts';
import { HttpError } from '../http.ts';
import { dayOf } from '../day.ts';
import { stamp } from './stamp.ts';
import { handoutGos } from './go-handout.ts';
import { startReach, whoStarts } from '../starters.ts';
import { NOT_BUILDERS } from './go.ts';

/** How many item events one pass reads. */
export const FIRE_BATCH = 500;
/** How long after a routine handed an item it does not hand it again for the same cause. */
export const REFIRE_MINUTES = 15;
/** The most items a scheduled run's query hands. */
export const SCHEDULE_ITEMS = 50;

interface EventRow {
  readonly position: string;
  readonly id: string;
  readonly at: Date;
  readonly item_id: string;
  readonly key: string;
  readonly kind_id: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly type: EventType;
  readonly agent_id: string | null;
  readonly actor_id: string | null;
  readonly data: EventData;
  readonly claim_agent: string | null;
  readonly claim_until: Date | null;
}

/** Why a routine fired: the item event and its item, or the schedule's minute. */
export type Cause = { readonly event: string; readonly type: EventType; readonly item: string } | { readonly schedule: string };

/** The person a routine's agent acts for, as a principal: what they may see bounds what a query matches. */
export async function asAgentPerson(db: Db, s: Standing, agentLabel: string): Promise<Principal> {
  const u = await maybe<{ subject: string; system_role: SystemRole | null }>(db, 'select subject, system_role from users where id = $1', [s.agentUser]);
  const teamIds = await memberTeams(db, s.agentUser, s.orgId);
  return { userId: s.agentUser, orgId: s.orgId, subject: u?.subject ?? s.agentUser, ...(u?.system_role ? { system: u.system_role } : {}), teamIds, surface: 'system', via: 'none', agent: { id: s.agentId, label: agentLabel }, background: { kind: 'routine', ref: '' } };
}

/** The items among `ids` a query matches, as the agent's person may see them. */
export async function matching(ctx: AppContext, as: Principal, query: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const reach = await reachOf(ctx, as);
  const c = await compileQuery(ctx, as, reach, query);
  const keys = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) for (const r of (await find(ctx, as, { ...c.find, ids: ids.slice(i, i + 100), limit: 100 }, reach)).rows) keys.add(r.key);
  return keys;
}

/** Whether a routine's trigger names this event, before the query and the delegation's reach are asked. */
function named(r: Routine, s: Standing, e: EventRow, kindId: string | undefined): boolean {
  if (e.agent_id === s.agentId || new Date(e.at).toISOString() < r.madeAt) return false;
  const t = r.trigger;
  if (t.on === 'moved') return e.type === 'moved' && e.kind_id === kindId && (e.data as Extract<EventData, { type: 'moved' }>).to === t.to;
  if (t.on === 'delegated') return e.type === 'delegated' && (e.data as Extract<EventData, { type: 'delegated' }>).to?.agentId === s.agentId;
  if (t.on === 'event') return t.events.includes(e.type);
  return false;
}

/** The items the routine handed lately, or that its agent works now: it does not hand them again. */
async function busy(db: Db, r: Routine, s: Standing, items: readonly EventRow[]): Promise<Set<string>> {
  const out = new Set(items.filter((e) => e.claim_agent === s.agentId && e.claim_until && e.claim_until > new Date()).map((e) => e.item_id));
  const lately = await db.query<{ item: string }>(`select distinct x as item from routine_fires f, unnest(f.items) x where f.routine_id = $1 and f.held is null and f.at > now() - interval '${REFIRE_MINUTES} minutes' and x = any($2::text[])`, [r.id, items.map((e) => e.item_id)]);
  for (const l of lately) out.add(l.item);
  return out;
}

const DAY = 86_400_000;

/** Stamps a routine's plan as its agent under the fire's run: the copy's key, or why it was refused. */
async function stampFor(ctx: AppContext, r: Routine, s: Standing, run: string, agent: string): Promise<{ readonly id: string; readonly key: string } | { readonly held: string }> {
  const rule = r.stamp!;
  const as: Principal = { ...(await asAgentPerson(ctx.db, s, agent)), run, background: { kind: 'routine', ref: String(r.number) } };
  const day = new Date(Date.parse(dayOf()) + rule.days * DAY).toISOString().slice(0, 10);
  try {
    const made = await stamp(ctx, as, rule.item, { [rule.anchor]: day, note: `${ROUTINES}/${r.number} (${r.name}) stamped this plan from ${rule.item}.` }, run);
    const id = (await ctx.db.query<{ id: string }>('select id from items where org_id = $1 and key = $2', [r.orgId, made.key]))[0]!.id;
    return { id, key: made.key };
  } catch (e) {
    if (e instanceof HttpError) return { held: `the stamp of ${rule.item} was refused: ${e.message}` };
    throw e;
  }
}

/** What one fire did: the run it named, or why it held back. */
export interface Fired {
  readonly routine: number;
  readonly run: string;
  readonly items: readonly string[];
  readonly held?: string;
}

/** The items a builder takes that one of these people may not start in their space, by id, with the line that says whom to ask. */
async function barredFor(db: Db, people: readonly string[], items: readonly { readonly id: string; readonly key: string }[]): Promise<{ readonly ids: ReadonlySet<string>; readonly why: string } | undefined> {
  if (!items.length) return undefined;
  const built = await db.query<{ id: string; key: string; space: string }>("select i.id, i.key, i.workspace_id as space from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and coalesce(k.root, '') <> all($2::text[]) order by i.key", [items.map((i) => i.id), [...NOT_BUILDERS]]);
  const reach = await Promise.all([...new Set(people)].map((who) => startReach(db, who, built.map((b) => b.id))));
  const barred = built.filter((b) => reach.some((r) => r.get(b.id) !== 'starts'));
  if (!barred.length) return undefined;
  const yes = [...(await whoStarts(db, barred.map((b) => b.space))).values()];
  return { ids: new Set(barred.map((b) => b.id)), why: `${barred.map((b) => b.key).join(', ')} ${barred.length === 1 ? 'needs' : 'need'} a start from someone who may start builders there: ${[...new Set(yes.map((y) => `${y.who} in ${y.space}`))].join(', and ')}` };
}

/** The items whose workspace's builders reached its limit, and why they wait. */
async function pausedFor(db: Db, orgId: string, items: readonly { readonly id: string; readonly key: string }[]): Promise<{ readonly ids: ReadonlySet<string>; readonly why: string } | undefined> {
  const held = await heldBySpace(db, orgId, items.map((i) => i.id));
  if (!held.size) return undefined;
  const keys = items.filter((i) => held.has(i.id)).map((i) => i.key);
  return { ids: new Set(held.keys()), why: `${keys.join(', ')} ${keys.length === 1 ? 'waits' : 'wait'}: the limit on what agents may spend building in ${keys.length === 1 ? 'its space' : 'their spaces'} is reached` };
}

/**
 * Keeps one fire and, unless a budget holds it back, puts its event on the
 * broker. The run id is the hub's: the runtime sends it as its run, so
 * every claim, change, and cost the run makes reads back to the routine.
 * `by` handed the items to the routine's agent, when a person did.
 */
export async function fire(ctx: AppContext, r: Routine, s: Standing, all: readonly { readonly id: string; readonly key: string }[], cause: Cause, by: readonly string[] = []): Promise<Fired> {
  const run = `routine-${r.number}-${ulid().toLowerCase()}`;
  const over = await reached(ctx.db, r.orgId, { agentId: s.agentId, routineId: r.id, personId: s.agentUser });
  const agent = (await agentLabels(ctx.db, [s.agentId])).get(s.agentId) ?? 'its agent';
  const limit = over ? (over.whose === 'person' ? `${agent}'s person is at the limit for their agents` : over.whose === 'house' ? "the house is at its cap for agents" : `${over.whose === 'agent' ? agent : `${ROUTINES}/${r.number}`} is at its budget`) : undefined;
  const barred = r.stamp || limit ? undefined : ((await barredFor(ctx.db, [s.agentUser, ...by], all)) ?? (await pausedFor(ctx.db, r.orgId, all)));
  const may = barred ? all.filter((i) => !barred.ids.has(i.id)) : all;
  // With none of its items its to start, the fire holds back and keeps them, with why.
  const items = may.length ? may : all;
  if (barred && may.length) ctx.log.info('routine.items.barred', { routine: r.number, why: barred.why });
  // A stamp is the fire's whole act: the run's item is the copy it made.
  const made = r.stamp && !limit ? await stampFor(ctx, r, s, run, agent) : undefined;
  const held = limit ?? (barred && !may.length ? barred.why : undefined) ?? (made && 'held' in made ? made.held : undefined);
  const handed = made && 'key' in made ? [made] : items;
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into routine_fires (id, org_id, routine_id, run, cause, items, held) values ($1, $2, $3, $4, $5, $6, $7)', [ulid(), r.orgId, r.id, run, JSON.stringify(cause), handed.map((i) => i.id), held ?? null]);
    if (held || r.stamp) return;
    const subject = `${ROUTINES}/${r.number}`;
    await toOutbox(tx, r.orgId, {
      id: ulid(),
      type: 'vantage.routine.fired',
      subject,
      time: new Date().toISOString(),
      suite: { actor: 'system:hub', authority: `delegation:${s.id}`, cause: 'event' in cause ? `event:${cause.event}` : `schedule:${cause.schedule}`, effects: items.length ? items.map((i) => i.key) : [subject] },
      data: { routine: r.number, name: r.name, delegation: s.number, agent: `agent:${s.agentId}`, for: `user:${s.agentUser}`, run, runKind: `routine:${r.number}`, items: items.map((i) => i.key), trigger: { ...r.trigger }, handout: r.handout, cause: { ...cause } },
    });
  });
  // A job run's items get a go, as a `handout`'s do (VAN-3172 point 2, VAN-3211): the check carries them like any started work.
  if (!held && !r.stamp && items.length) {
    try {
      const as = { ...(await asAgentPerson(ctx.db, s, agent)), run, background: { kind: 'routine' as const, ref: String(r.number) } };
      await handoutGos(ctx, as, { by: as.userId, words: `${ROUTINES}/${r.number} (${r.name}) handed these on ${'event' in cause ? `${cause.type} of ${cause.item}` : 'its schedule'}.`, items: items.map((i) => i.key) });
    } catch (err) {
      ctx.log.warn('routine.go.failed', { routine: r.number, run, error: err as Error });
    }
  }
  if (over) await tellReached(ctx, r.orgId, [s.agentUser, s.grantedBy], `${agent} under ${ROUTINES}/${r.number}`, over.standing);
  ctx.log.info('routine.fired', { routine: r.number, run, items: handed.length, stamped: made && 'key' in made ? made.key : null, held: held ?? null });
  return { routine: r.number, run, items: handed.map((i) => i.key), ...(held ? { held } : {}) };
}

/** One pass over the item events since the bookmark: what fired. */
export async function fireRoutines(ctx: AppContext, orgId: string): Promise<{ read: number; fired: Fired[] }> {
  const routines = await liveRoutines(ctx.db, orgId);
  const mark = await maybe<{ position: string }>(ctx.db, 'select position from routine_cursors where org_id = $1', [orgId]);
  // The first pass starts where the oldest routine in force was made: a routine fires on what happens after it, never on history.
  if (!mark) {
    if (!routines.length) return { read: 0, fired: [] };
    await ctx.db.query('insert into routine_cursors (org_id, position) select $1, coalesce(max(position), 0) from item_events where org_id = $1 and at < $2 on conflict do nothing', [orgId, routines.reduce((a, r) => (r.madeAt < a ? r.madeAt : a), routines[0]!.madeAt)]);
    return fireRoutines(ctx, orgId);
  }
  // Up to the oldest write still open: the bookmark never passes an event that has yet to commit (VAN-3120).
  const bound = await feedBound(ctx.db);
  const events = await ctx.db.query<EventRow>(
    `select e.position, e.id, e.at, e.item_id, i.key, i.kind_id, i.workspace_id, i.scope, e.type, e.agent_id, e.actor_id, e.data, i.claim_agent, i.claim_until
       from item_events e join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id
      where e.org_id = $1 and e.position > $2 and e.position <= $3 order by e.position limit ${FIRE_BATCH}`,
    [orgId, mark.position, bound],
  );
  const fired: Fired[] = [];
  for (const r of routines.filter((x) => x.trigger.on !== 'schedule')) {
    const s = await standingById(ctx.db, r.delegationId);
    if (!s || !inForce(s)) continue;
    // A trigger names its kind as it was written: an address, or a code that was the kind's prefix.
    const kindId = r.trigger.on === 'moved' ? (await kindNamed(ctx.db, orgId, r.trigger.kind))?.id : undefined;
    const hits = events.filter((e) => named(r, s, e, kindId));
    if (!hits.length) continue;
    // An item the routine's delegation does not give its agent is not its, except one handed to the agent by name.
    const given: EventRow[] = [];
    for (const e of hits) if (r.trigger.on === 'delegated' || (await covering(ctx.db, s.agentId, { orgId, kindId: e.kind_id, scope: e.scope, workspaceId: e.workspace_id })).some((d) => d.id === s.id)) given.push(e);
    let chosen = given;
    if (r.trigger.on === 'event' && given.length) {
      const as = await asAgentPerson(ctx.db, s, (await agentLabels(ctx.db, [s.agentId])).get(s.agentId) ?? 'agent');
      const keys = await matching(ctx, as, r.trigger.query, [...new Set(given.map((e) => e.item_id))]);
      chosen = given.filter((e) => keys.has(e.key));
    }
    const skip = await busy(ctx.db, r, s, chosen);
    const firsts = new Map<string, EventRow>();
    for (const e of chosen) if (!skip.has(e.item_id) && !firsts.has(e.item_id)) firsts.set(e.item_id, e);
    for (const group of HANDOUT_RULES[r.handout]([...firsts.keys()], r.pack)) {
      const first = firsts.get(group[0]!)!;
      fired.push(await fire(ctx, r, s, group.map((id) => ({ id, key: firsts.get(id)!.key })), { event: first.id, type: first.type, item: first.key }, r.trigger.on === 'delegated' ? group.flatMap((id) => firsts.get(id)!.actor_id ?? []) : []));
    }
  }
  const last = events.at(-1)?.position;
  if (last) await ctx.db.query('update routine_cursors set position = greatest(position, $2) where org_id = $1', [orgId, last]);
  // A full batch means more wait: the next pass reads on at once.
  if (events.length === FIRE_BATCH) await enqueue(ctx.db, { orgId, kind: 'routines', payload: {}, dedupeKey: routinesKey(orgId) });
  return { read: events.length, fired };
}

/** The routines on a schedule due in the minute containing `at`, across organizations. */
export async function dueRoutines(db: Db, at: Date): Promise<{ id: string; orgId: string }[]> {
  const rows = await db.query<{ id: string; org_id: string; cron: string }>("select id, org_id, trigger ->> 'cron' as cron from routines where ended_at is null and not paused and trigger ->> 'on' = 'schedule'");
  return rows.filter((r) => cronMatches(r.cron, at)).map((r) => ({ id: r.id, orgId: r.org_id }));
}

/** Fires one scheduled routine for its minute: the open items its query matches then, or none for work that needs no item. */
export async function fireScheduled(ctx: AppContext, routineId: string, minute: string): Promise<Fired[]> {
  const r = await routineById(ctx.db, routineId);
  if (!r || r.endedAt || r.paused || r.trigger.on !== 'schedule') return [];
  const s = await standingById(ctx.db, r.delegationId);
  if (!s || !inForce(s)) return [];
  let items: { id: string; key: string }[] = [];
  if (r.trigger.query) {
    const as = await asAgentPerson(ctx.db, s, (await agentLabels(ctx.db, [s.agentId])).get(s.agentId) ?? 'agent');
    const reach = await reachOf(ctx, as);
    const c = await compileQuery(ctx, as, reach, r.trigger.query);
    const rows = (await find(ctx, as, { ...c.find, open: true, limit: SCHEDULE_ITEMS }, reach)).rows.map((x) => x.key);
    const ids = rows.length ? await ctx.db.query<{ id: string; key: string; kind_id: string; scope: string | null; workspace_id: string }>('select id, key, kind_id, scope, workspace_id from items where org_id = $1 and key = any($2::text[]) order by key', [r.orgId, rows]) : [];
    for (const i of ids) if ((await covering(ctx.db, s.agentId, { orgId: r.orgId, kindId: i.kind_id, scope: i.scope, workspaceId: i.workspace_id })).some((d) => d.id === s.id)) items.push({ id: i.id, key: i.key });
    if (!items.length) return [];
  }
  const groups = items.length ? HANDOUT_RULES[r.handout](items.map((i) => i.id), r.pack) : [[]];
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: Fired[] = [];
  for (const g of groups) out.push(await fire(ctx, r, s, g.map((id) => byId.get(id)!), { schedule: minute }));
  return out;
}
