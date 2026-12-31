/**
 * The hub fires installed jobs (ORC-0062 point 6); the runtime runs them.
 * Six things start one: a day of a person's journal saved, item events in
 * the install's workspace, a schedule, the times each person picked among
 * its template's (VAN-3112), a clock time each night, read in each
 * person's own time zone, which hands the job that person's day, and
 * requests another hub's read found for the space (VAN-3213). Each passes through one queued
 * check before it fires, so a burst of saves or events is one fire, and a
 * clock alone never starts a model (ORC-4007): the check counts the work
 * since the last fire first, and fires only when there is some. A journal
 * day fires a person's run once, after the day's first quiet spell. A fire
 * past its install's budget, or the organization's cap, holds back and
 * keeps why. What a fire sends is its own outbox (runner.ts).
 */
import { natureOf } from '../tracking/request-types.ts';
import { afterHeld, itemsBeforeJob, itemsWithJob, jobOfState, namesJob, sendToJob } from './triage.ts';
import { isShipped, kindById, kindIds, type KindDef } from '../tracking/kinds.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { randomId } from '../crypto.ts';
import { enqueue, wakeWorkers } from '../worker/jobs.ts';
import { cronMatches } from '../worker/cron.ts';
import { envelope } from '../events/envelope.ts';
import { EVENT_TRIGGERS, INSTALLS, STRONGEST, heldWorkspace, installById, installsNaming, isOn, jobSettings, liveInstalls, type Install, type JobTrigger } from './install.ts';
import { shippedJob } from './shipped.ts';
import { jobRunner, sendKey } from './runner.ts';
import { askGrant, WAITS_ON_VISIT } from './grant.ts';
import { startsAfter, waitsFor } from './after.ts';
import { defaultValues, periodsOf, timesOf, type Option, type Values } from './fit.ts';
import { installRoom } from './room.ts';
import { expectedOn, timeSetting } from '../time/settings.ts';
import { feedBehind } from './feed.ts';
import { nightsOwed } from './nights.ts';
import { owedTo, type OwedPage } from '../guide/owed.ts';
import { feedBound } from '../tracking/feed.ts';
import { stateById } from '../tracking/store.ts';
import { weighedOf } from '../tracking/align-read.ts';
import { ITEM_QUIET_MINUTES, staleRead, type StaleChange } from './stale-queue.ts';
import type { PlanLook } from './plan-queue.ts';
import { clockIn, dayOf, timeZone } from '../day.ts';
import { readPrefs } from '../prefs/repo.ts';
import { RELEASED_READ, type Shipped } from './released-queue.ts';
import type { Owed } from './showcase-queue.ts';
import { INTAKE_READ, type Taken } from './intake-queue.ts';
import { BACKGROUND_WRITERS } from '../journal/writers.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** The job that drafts a guide's pages. */
export const GUIDE_JOB = 'guide';
/** The type of the event a fire sends. */
export const JOB_FIRED = 'vantage.job.fired';
/** How long a journal stays still before its day fires. */
export const JOURNAL_QUIET_MINUTES = 30;
/** How long a person's conversations stay still before their waiting turns fire their journal job (JNL-5002). */
export const TURNS_QUIET_MINUTES = 5;
/** The longest a waiting turn holds off its person's journal job while new turns keep arriving. */
export const TURNS_MOST_MINUTES = 30;
/** How many item events one pass reads. */
export const PASS_BATCH = 500;

/** A run of a job Vantage ships, sampled for its reviewer to grade (VAN-3216). */
export interface ReviewCause {
  readonly run: string;
  readonly install: string;
  readonly template: string;
}

/** What started a fire. `keys` are the items it was handed, which its run locks while it works (tracking/lock.ts); its run never reads them. */
export type Cause = { readonly review: ReviewCause } | { readonly journal: string } | { readonly turns: { readonly waiting: number; readonly newest: string } } | { readonly night: string; readonly minute: string } | { readonly items: number; readonly first: string; readonly keys?: readonly string[] } | { readonly schedule: string } | { readonly stale: StaleChange; readonly keys?: readonly string[] } | { readonly plan: PlanLook } | { readonly released: { readonly items: readonly Shipped[] } } | { readonly intake: { readonly requests: readonly Taken[] } } | { readonly showcase: Owed } | { readonly guide: { readonly read: string; readonly pages: readonly OwedPage[] }; readonly minute: string } | Hand;

/** A run a person asked for by hand: who asked, and what they asked of it, when they said. */
export interface Hand {
  readonly hand: string;
  readonly ask?: string;
  /** For a job that finished work starts: the one item this run is for, by key. */
  readonly item?: string;
}

/** What one check did: fired a run, held it back and why, or found nothing to do. */
/** The fire a run came from, when a job started it. */
export async function fireOf(db: Db, p: Pick<Principal, 'orgId' | 'run'>): Promise<{ install_id: string; template: string; person: string | null } | undefined> {
  if (!p.run) return undefined;
  return maybe(db, 'select f.install_id, i.template, f.person from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.run = $2', [p.orgId, p.run]);
}

export interface Fired {
  readonly install: string;
  readonly person: string | null;
  readonly run?: string;
  readonly held?: string;
  readonly skipped?: string;
}

/** The key that keeps one pass over an organization's item events queued at a time. */
export const passKey = (orgId: string): string => `job-pass:${orgId}`;

/** Queues a pass over the item events once this transaction commits, when an install reads them. Call inside the transaction that appends the events. */
export async function queueJobPass(tx: Db, orgId: string): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-pass', '{}'::jsonb, now(), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = any($4))
     on conflict do nothing returning id`,
    [randomId(), orgId, passKey(orgId), EVENT_TRIGGERS],
  );
  if (rows.length) await wakeWorkers(tx);
}

/** Queues one check of an install for a person, at `runAt`. One already queued for the same thing runs `later` of the two, `then` when this one asks, or stays as it was `kept`. */
async function queueCheck(db: Db, orgId: string, payload: Record<string, unknown>, key: string, runAt: Date, again: 'later' | 'then' | 'kept'): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key) values ($1, $2, 'job-check', $3, $4, 3, $5)
     on conflict (dedupe_key) where state = 'queued' do ${again === 'kept' ? 'nothing' : `update set run_at = ${again === 'then' ? 'excluded.run_at' : 'greatest(jobs.run_at, excluded.run_at)'}, updated_at = now()`} returning id`,
    [randomId(), orgId, JSON.stringify(payload), runAt, key],
  );
  if (rows.length) await wakeWorkers(db);
}

/** Queues an install's check on the items that changed, once the space has been quiet; one already queued stays. */
const queueItemsCheck = (db: Db, orgId: string, install: string, person: string | null, now: Date): Promise<void> => queueCheck(db, orgId, { install, person, items: true }, `job-check:${install}:${person ?? 'workspace'}:items`, new Date(now.getTime() + ITEM_QUIET_MINUTES * 60_000), 'kept');

/** Has a space job look again now for the work that waits on it: its last run ended or was stopped with some of it undone. */
export const recheckInstall = (db: Db, orgId: string, install: string): Promise<void> => queueCheck(db, orgId, { install, person: null, items: true }, `job-check:${install}:workspace:items`, new Date(), 'kept');

/** Has a space's triage agent take up the requests that were waiting before it could: it was turned on, began to triage by itself, or its space's jobs run again. */
export const takeWaiting = (db: Db, orgId: string, install: string): Promise<void> => queueCheck(db, orgId, { install, person: null, waiting: true }, `job-check:${install}:workspace:waiting`, new Date(), 'kept');

/** A journal day saved by a person: each personal job on for them that starts on their journal checks once the day is quiet. */
export async function journalSaved(ctx: AppContext, orgId: string, userId: string, day: string, now = new Date()): Promise<number> {
  if (!jobRunner(ctx.config)) return 0;
  const installs = (await installsNaming(ctx.db, orgId, userId)).filter((i) => i.trigger.on === 'journal' && isOn(i, userId));
  for (const i of installs) {
    // The day fires once: a fire already kept for it needs no check.
    if (await maybe(ctx.db, 'select 1 as x from job_fires where key = $1', [journalKey(i.id, userId, day)])) continue;
    await queueCheck(ctx.db, orgId, { install: i.id, person: userId, journal: day }, `job-check:${i.id}:${userId}:${day}`, new Date(now.getTime() + JOURNAL_QUIET_MINUTES * 60_000), 'later');
  }
  return installs.length;
}

const journalKey = (install: string, person: string, day: string): string => `journal:${install}:${person}:${day}`;

/**
 * A person's turns wait (JNL-5002): a turn arrived, their job on finished
 * turns was turned on, or they let background runs write their journal.
 * Each personal job on for them that starts on finished turns checks once
 * their conversations have been quiet for `TURNS_QUIET_MINUTES`. Each new
 * turn moves the check later, so a burst is one run; but never past
 * `TURNS_MOST_MINUTES` after the oldest waiting turn arrived, so a person
 * whose agents never go quiet still gets their journal. With no turn
 * waiting, nothing is queued.
 */
export async function turnsSaved(ctx: AppContext, orgId: string, userId: string, now = new Date()): Promise<number> {
  if (!jobRunner(ctx.config)) return 0;
  const installs = (await installsNaming(ctx.db, orgId, userId)).filter((i) => i.trigger.on === 'turns' && isOn(i, userId));
  if (!installs.length) return 0;
  const waits = await maybe<{ at: Date | null; still: boolean | null }>(ctx.db, "select min(received_at) as at, bool_and(open) as still from journal_turns where org_id = $1 and user_id = $2 and state = 'waiting' and not again", [orgId, userId]);
  if (!waits?.at) return 0;
  const most = new Date(waits.at).getTime() + TURNS_MOST_MINUTES * 60_000;
  // A turn whose agent still has work running is quiet, not over: while only such turns wait, they wait their most, so the day hears how each came out.
  const runAt = new Date(waits.still ? most : Math.min(now.getTime() + TURNS_QUIET_MINUTES * 60_000, most));
  for (const i of installs) await queueCheck(ctx.db, orgId, { install: i.id, person: userId, turns: true }, `job-check:${i.id}:${userId}:turns`, runAt, 'then');
  return installs.length;
}

/** The agents named for a template: the job's own agent, whose changes never fire it. */
async function templateAgents(db: Db, orgId: string, template: string): Promise<string[]> {
  return (await db.query<{ id: string }>('select id from agents where org_id = $1 and name = $2', [orgId, template])).map((r) => r.id);
}

/** One pass over the item events since the bookmark: each install they concern checks once its quiet spell is over. */
export async function jobPass(ctx: AppContext, orgId: string, now = new Date()): Promise<{ read: number; checks: number }> {
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => EVENT_TRIGGERS.includes(i.trigger.on));
  const mark = await maybe<{ position: string }>(ctx.db, 'select position from job_cursors where org_id = $1', [orgId]);
  // The first pass starts at the newest event: an install fires on what happens after it, never on history.
  if (!mark) {
    await ctx.db.query('insert into job_cursors (org_id, position) select $1, coalesce(max(position), 0) from item_events where org_id = $1 on conflict do nothing', [orgId]);
    return { read: 0, checks: 0 };
  }
  // Up to the oldest write still open: the bookmark never passes an event that has yet to commit (VAN-3120).
  const bound = await feedBound(ctx.db);
  const events = await ctx.db.query<{ position: string; item_id: string; kind_id: string; workspace_id: string; actor_id: string | null; agent_id: string | null; type: string; from: string | null; to: string | null; state: string; typed: string | null; arrived: boolean }>(
    `select e.position, e.item_id, i.kind_id, i.workspace_id, e.actor_id, e.agent_id, e.type, e.data->>'from' as from, e.data->>'to' as to, i.state, e.data->'labels'->>'type' as typed, e.type = 'rekinded' and e.data ? 'workspaceId' as arrived from item_events e join items i on i.id = e.item_id join item_kinds k on k.id = i.kind_id
      where e.org_id = $1 and e.position > $2 and e.position <= $3 order by e.position limit ${PASS_BATCH}`,
    [orgId, mark.position, bound],
  );
  let checks = 0;
  if (jobRunner(ctx.config)) {
    const defs = new Map<string, KindDef | undefined>();
    const defOf = async (kindId: string): Promise<KindDef | undefined> => {
      if (!defs.has(kindId)) defs.set(kindId, (await kindById(ctx.db, kindId))?.definition);
      return defs.get(kindId);
    };
    for (const i of installs) {
      const own = new Set(await templateAgents(ctx.db, orgId, i.template));
      const wanted = i.trigger.on === 'item' && i.trigger.kinds?.length ? await triggerKinds(ctx.db, orgId, i.trigger.kinds, i.workspaceId) : undefined;
      const mine = events.filter((e) => e.workspace_id === i.workspaceId && !(e.agent_id && own.has(e.agent_id)));
      const hits = i.trigger.on === 'triage' ? await triageHits(ctx, orgId, i, mine, defOf) : mine.filter((e) => matchesItem(i.trigger, e.type, e.kind_id, wanted));
      const people = i.mode === 'workspace' ? (hits.length && isOn(i) ? [null] : []) : [...new Set(hits.map((e) => e.actor_id).filter((u): u is string => !!u && isOn(i, u)))];
      for (const person of people) {
        await queueItemsCheck(ctx.db, orgId, i.id, person, now);
        checks++;
      }
    }
  }
  const last = events.at(-1)?.position;
  if (last) await ctx.db.query('update job_cursors set position = greatest(position, $2) where org_id = $1', [orgId, last]);
  if (events.length === PASS_BATCH) await enqueue(ctx.db, { orgId, kind: 'job-pass', payload: {}, dedupeKey: passKey(orgId) });
  return { read: events.length, checks };
}

/**
 * What fires the space's triage agent in a pass (VAN-3134): each item moved
 * into a state that waits on it, or answered while it still sits there.
 * When it triages by itself, the hub first sends it each item filed or
 * answered in the space, so the sending is a hit too; an item it gave back
 * stays with people. An item filed by someone outside the space's team is
 * sent to it either way, to be aligned before anyone accepts it (VAN-3148),
 * and so is one whose type is set to one that asks for a change, which starts its weighing
 * (VAN-3155); one its asker answers back after a decline stays with people
 * (VAN-3149). One another space sent on arrives as a new one does.
 */
async function triageHits<E extends { item_id: string; kind_id: string; type: string; from: string | null; to: string | null; state: string; typed?: string | null; arrived?: boolean }>(ctx: AppContext, orgId: string, i: Install, events: readonly E[], defOf: (kindId: string) => Promise<KindDef | undefined>): Promise<E[]> {
  const hits: E[] = [];
  for (const e of events) {
    const def = await defOf(e.kind_id);
    if (!def || !namesJob(def)) continue;
    // An answer to a question the agent asked brings the item back to it where it still sits with the agent (VAN-3137).
    if ((e.type === 'moved' && e.to && jobOfState(def, e.to) === 'triage') || (e.type === 'answered' && jobOfState(def, e.state) === 'triage')) hits.push(e);
    else if (i.trigger.on === 'triage' && isOn(i) && ((i.trigger.itself && (e.type === 'created' || e.arrived || e.type === 'answered')) || ((e.type === 'created' || e.arrived || (e.type === 'changed' && !!e.typed && natureOf(def, e.typed) === 'change')) && (await fromOutside(ctx.db, e.item_id)))) && (await sendToJob(ctx.db, orgId, e.item_id, 'triage'))) hits.push(e);
  }
  return hits;
}

/** Sends the triage agent what waited before it could take it, by the rule a pass sends a new request by, then has it look once the space is quiet. */
async function sendWaiting(ctx: AppContext, i: Install): Promise<Fired> {
  if (i.trigger.on !== 'triage' || !jobRunner(ctx.config)) return { install: i.id, person: null, skipped: 'it takes up no waiting requests' };
  let sent = 0;
  for (const id of await itemsBeforeJob(ctx.db, i.workspaceId, 'triage')) if ((i.trigger.itself || (await fromOutside(ctx.db, id))) && (await sendToJob(ctx.db, i.orgId, id, 'triage'))) sent++;
  // Its own look, on the key a pass uses: an organization's first pass reads no history, so it would miss these.
  if ((await itemsWithJob(ctx.db, i.workspaceId, 'triage')).length) await queueItemsCheck(ctx.db, i.orgId, i.id, null, new Date());
  ctx.log.info('jobs.triage.waiting', { install: i.id, sent });
  return { install: i.id, person: null, skipped: `sent it ${sent} waiting; it looks once the space is quiet` };
}

/** Whether an item's asker is in a lane its space weighs (VAN-3155), read now. */
async function fromOutside(db: Db, itemId: string): Promise<boolean> {
  const item = await stateById(db, itemId);
  return !!item && (await weighedOf(db, item)).outside;
}

/** Whether an event is one the trigger names; `kinds` is the trigger's kinds by id, when it names any. */
function matchesItem(t: JobTrigger, type: string, kindId: string, kinds: readonly string[] | undefined): boolean {
  return t.on === 'item' && t.events.includes(type as never) && (!kinds || kinds.includes(kindId));
}

/**
 * The kinds a trigger names, by id. A name is a kind of the install's
 * space by its slug, address, or prefix; one that names none there and is
 * a shipped kind (`roadmap-item`, `insight`) names every kind of the space
 * built on it, so a job Vantage ships fires on a space's roadmap from the
 * day its roadmap type is made, whatever the space calls it.
 */
async function triggerKinds(db: Db, orgId: string, names: readonly string[], workspaceId: string): Promise<string[]> {
  const home = await slugOf(db, workspaceId);
  const out = new Set<string>();
  for (const n of names) {
    const own = await kindIds(db, orgId, [n], home);
    // An install keeps a kind's name in upper case, as a prefix is written.
    const base = n.toLowerCase();
    const built = !own.length && isShipped(base) ? (await db.query<{ id: string }>('select id from item_kinds where org_id = $1 and workspace_id = $2 and root = $3', [orgId, workspaceId, base])).map((r) => r.id) : [];
    for (const id of [...own, ...built]) out.add(id);
  }
  return [...out];
}

const slugOf = async (db: Db, workspaceId: string): Promise<string | undefined> => (await workspaceById(db, workspaceId))?.slug;

/** Whether a clock time (`HH:MM`, the estate's) is the minute containing `at`. */
const atClock = (clock: string, at: Date): boolean => cronMatches(`${Number(clock.slice(3))} ${Number(clock.slice(0, 2))} * * *`, at);

/**
 * Whether picks come due in the minute containing `at`: a clock time picked,
 * on a workday only, or how often picked. A time picked serves people at
 * work, so a day the organization expects no hours (a weekend, unless its
 * time settings say otherwise) runs none.
 */
const picked = (options: readonly Option[], values: Values | undefined, at: Date, workday: boolean): boolean => (workday && timesOf(options, values).some((c) => atClock(c, at))) || periodsOf(options, values).some((c) => cronMatches(c, at));

/** Whether the estate's day containing `at` is one the organization expects hours on (VAN-3095). */
export async function workdayAt(db: Db, orgId: string, at: Date): Promise<boolean> {
  return expectedOn(await timeSetting(db, orgId), dayOf(at)) > 0;
}

/** Who an install on picked times serves in the minute containing `at`, on a workday or not: the workspace (null), or each person on whose picks include it (VAN-3112). */
export function dueFor(i: Pick<Install, 'mode' | 'options' | 'values' | 'people' | 'onBy'>, at: Date, workday: boolean): (string | null)[] {
  if (i.mode === 'workspace') return i.onBy !== null && picked(i.options, i.values, at, workday) ? [null] : [];
  return i.people.filter((x) => x.on && picked(i.options, x.values, at, workday)).map((x) => x.user);
}

/** A person's own time zone: the one they picked, else the estate's. */
export async function zoneOf(db: Db, userId: string): Promise<string> {
  const picked = (await readPrefs(db, userId))['time.zone'];
  return picked === 'hub' || picked === 'device' ? timeZone() : picked;
}

/** The people a nightly install is due for in the minute containing `at`, each with the day it is for them there. */
export async function nightsDue(db: Db, i: Pick<Install, 'trigger' | 'people'>, at: Date): Promise<{ person: string; day: string }[]> {
  if (i.trigger.on !== 'nightly') return [];
  const out: { person: string; day: string }[] = [];
  for (const x of i.people.filter((p) => p.on)) {
    const here = clockIn(await zoneOf(db, x.user), at);
    if (here.clock === i.trigger.at) out.push({ person: x.user, day: here.day });
  }
  return out;
}

/** The installs on a schedule, on times someone picked, or on a night, due in the minute containing `at`, across organizations. */
export async function dueInstalls(db: Db, at: Date): Promise<{ id: string; orgId: string }[]> {
  const rows = await db.query<{ id: string; org_id: string; cron: string }>("select id, org_id, trigger ->> 'cron' as cron from job_installs where removed_at is null and trigger ->> 'on' = 'schedule'");
  const times = await db.query<{ id: string; org_id: string; mode: Install['mode']; options: Install['options']; values: Install['values']; people: Install['people']; on_by: string | null }>("select id, org_id, mode, options, \"values\", people, on_by from job_installs where removed_at is null and trigger ->> 'on' = 'times'");
  const nights = await db.query<{ id: string; org_id: string; trigger: Install['trigger']; people: Install['people'] }>("select id, org_id, trigger, people from job_installs where removed_at is null and trigger ->> 'on' = 'nightly'");
  const due: { id: string; orgId: string }[] = [];
  for (const r of nights) if ((await nightsDue(db, r, at)).length) due.push({ id: r.id, orgId: r.org_id });
  const workdays = new Map<string, boolean>();
  for (const org of new Set(times.map((r) => r.org_id))) workdays.set(org, await workdayAt(db, org, at));
  return [
    ...due,
    ...rows.filter((r) => cronMatches(r.cron, at)).map((r) => ({ id: r.id, orgId: r.org_id })),
    ...times.filter((r) => dueFor({ mode: r.mode, options: r.options, values: r.values, people: r.people, onBy: r.on_by }, at, workdays.get(r.org_id)!).length).map((r) => ({ id: r.id, orgId: r.org_id })),
  ];
}

/** A schedule's minute: the install checks at once, for the workspace or for each person it is on for. */
export async function scheduleDue(ctx: AppContext, orgId: string, installId: string, minute: string): Promise<Fired[]> {
  const i = await installById(ctx.db, orgId, installId);
  if (!i || i.removedAt) return [];
  if (i.trigger.on === 'times') {
    const out: Fired[] = [];
    // A template that runs at each time picked fires there and then; any other checks for work first (VAN-3112).
    const at = new Date(`${minute}:00.000Z`);
    for (const person of dueFor(i, at, await workdayAt(ctx.db, orgId, at))) out.push(i.trigger.each ? await fireInstall(ctx, i, person, { schedule: minute }, `times:${i.id}:${person ?? 'workspace'}:${minute}`, new Date(), await waitsFor(ctx.db, i, person, at)) : await check(ctx, { install: i.id, person, schedule: minute }, orgId));
    return out;
  }
  // A night is each person's own: it checks for them at their clock time, for their day.
  if (i.trigger.on === 'nightly') {
    const out: Fired[] = [];
    for (const n of await nightsDue(ctx.db, i, new Date(`${minute}:00.000Z`))) {
      const tonight = await check(ctx, { install: i.id, person: n.person, schedule: minute, night: n.day }, orgId);
      out.push(tonight);
      // What holds tonight back would hold the nights before it too.
      if (!i.trigger.each || !tonight.run || tonight.held) continue;
      for (const day of await nightsOwed(ctx.db, i, n.person, n.day, await zoneOf(ctx.db, n.person))) out.push(await fireInstall(ctx, i, n.person, { night: day, minute }, `night:${i.id}:${n.person}:${day}:on:${n.day}`));
    }
    return out;
  }
  if (i.trigger.on !== 'schedule') return [];
  const people = i.mode === 'workspace' ? [null] : i.people.filter((x) => x.on).map((x) => x.user);
  const out: Fired[] = [];
  for (const person of people) out.push(await check(ctx, { install: i.id, person, schedule: minute }, orgId));
  return out;
}

/** When an install last fired for a person (held fires aside), or when it was turned on for them. */
async function since(db: Db, i: Install, person: string | null): Promise<Date> {
  const last = await maybe<{ at: Date }>(db, `select max(at) as at from job_fires where install_id = $1 and ${person ? 'person = $2' : 'person is null'} and held is null`, person ? [i.id, person] : [i.id]);
  const on = person ? i.people.find((x) => x.user === person)?.at : i.onAt;
  return new Date(last?.at ?? on ?? i.installedAt);
}

/**
 * The plain check (ORC-4007): how much changed for the job since it last
 * ran, read from the hub's own records with no model. Item events in the
 * install's workspace (a personal job's person's own, for a personal job),
 * of the trigger's types and kinds, and journal days saved there; the
 * job's own agent's changes never count.
 */
export async function workSince(ctx: AppContext, i: Install, person: string | null, from: Date): Promise<{ items: number; first: string | null; keys: string[]; journal: number }> {
  const own = await templateAgents(ctx.db, i.orgId, i.template);
  const t = i.trigger;
  const types = t.on === 'item' ? [...t.events] : null;
  const kinds = t.on === 'item' && t.kinds?.length ? await triggerKinds(ctx.db, i.orgId, t.kinds, i.workspaceId) : null;
  const items = await ctx.db.query<{ n: number; first: string | null; keys: string[] | null }>(
    `select count(*)::int as n, min(i.key) as first, array_agg(distinct i.key) as keys
       from items i join item_kinds k on k.id = i.kind_id cross join lateral (select * from item_events x where x.item_id = i.id and x.at > $3) e
      where i.org_id = $1 and i.workspace_id = $2 and i.updated_at > $3 and (e.agent_id is null or not (e.agent_id = any($4::text[])))
        and ($5::text is null or e.actor_id = $5) and ($6::text[] is null or e.type = any($6::text[])) and ($7::text[] is null or k.id = any($7::text[]))`,
    [i.orgId, i.workspaceId, from, own, person, types, kinds],
  );
  const journal = t.on === 'item' ? 0 : Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from journal_versions where org_id = $1 and created_at > $2 and ($3::text is null or author_user_id = $3) and ($3::text is not null or workspace_id = $4)', [i.orgId, from, person, i.workspaceId]))[0]?.n ?? 0);
  return { items: Number(items[0]?.n ?? 0), first: items[0]?.first ?? null, keys: items[0]?.keys ?? [], journal };
}

/** One queued check: an item burst, a quiet journal day, or a schedule's minute. It fires only when the work is there. */
export async function check(ctx: AppContext, payload: Record<string, unknown>, orgId: string): Promise<Fired> {
  const id = String(payload['install']);
  const person = typeof payload['person'] === 'string' ? payload['person'] : null;
  const i = await installById(ctx.db, orgId, id);
  if (!i) return { install: id, person, skipped: 'no such install' };
  // An install that may not fire now counts no work.
  const why = await notEligible(ctx, i, person);
  if (why) return { install: id, person, skipped: why };
  if (payload['waiting'] === true) return sendWaiting(ctx, i);
  // Finished turns fire once for each burst: when the newest waiting turn came names the fire, so a check that finds the same turns again is that fire.
  if (payload['turns'] === true && person) {
    const w = await maybe<{ n: number; newest: string | null }>(ctx.db, "select count(*)::int as n, to_char(max(received_at) at time zone 'UTC', 'YYYYMMDD\"T\"HH24MISS.US') as newest from journal_turns where org_id = $1 and user_id = $2 and state = 'waiting' and not again", [orgId, person]);
    if (!w?.n || !w.newest) return { install: id, person, skipped: 'no turn waits for the journal' };
    // Its writes would be refused (VAN-2018): it costs nothing until its person lets background runs write their journal.
    const home = await maybe<{ on: boolean }>(ctx.db, "select coalesce(settings->>$3 = 'on', false) as on from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null limit 1", [orgId, person, BACKGROUND_WRITERS]);
    if (!home?.on) return { install: id, person, skipped: 'background writers are off for the journal' };
    return fireInstall(ctx, i, person, { turns: { waiting: Number(w.n), newest: w.newest } }, `turns:${i.id}:${person}:${w.newest}`);
  }
  if (typeof payload['journal'] === 'string') return fireInstall(ctx, i, person, { journal: payload['journal'] }, journalKey(i.id, person ?? '', payload['journal']));
  // A night fires once for its day. Unless its job runs every night, it fires only when the person's journal changed since the last run: a quiet night spends nothing.
  if (typeof payload['night'] === 'string') {
    const every = i.trigger.on === 'nightly' && i.trigger.each === true;
    const from = await since(ctx.db, i, person);
    const { journal } = await workSince(ctx, i, person, from);
    if (!every && !journal) {
      ctx.log.info('jobs.check.idle', { install: i.id, person, night: payload['night'], since: from.toISOString() });
      return { install: i.id, person, skipped: `their journal did not change since ${from.toISOString()}` };
    }
    return fireInstall(ctx, i, person, { night: payload['night'], minute: String(payload['schedule'] ?? '') }, `night:${i.id}:${person ?? ''}:${payload['night']}`);
  }
  // The triage agent is due while anything in its space waits on it (VAN-3134).
  if (i.trigger.on === 'triage') {
    const waiting = await itemsWithJob(ctx.db, i.workspaceId, 'triage');
    if (!waiting.length) return { install: id, person, skipped: 'nothing in its space waits on it' };
    const fired = await fireInstall(ctx, i, person, { items: waiting.length, first: waiting[0]!.key, keys: waiting.map((w) => w.key) });
    // A held fire is never sent later, so what waited on it goes to people.
    if (fired.held) await afterHeld(ctx.db, orgId, i.workspaceId, 'triage', fired.held);
    return fired;
  }
  // The guide job is due while its space's guide owes a page no run was handed (VAN-5098).
  if (i.template === GUIDE_JOB) {
    const owed = await owedTo(ctx, i);
    if (typeof owed === 'string') return { install: id, person, skipped: owed };
    return fireInstall(ctx, i, person, { guide: owed, minute: String(payload['schedule'] ?? '') });
  }
  // A job that reads its feed is due while anything in it is unfinished (VAN-3115).
  const behind = await feedBehind(ctx.db, i, person);
  if (behind !== undefined) {
    if (!behind) {
      ctx.log.info('jobs.check.idle', { install: i.id, person, feed: 'read to the end' });
      return { install: id, person, skipped: 'its feed is read to the end' };
    }
    return fireInstall(ctx, i, person, typeof payload['schedule'] === 'string' ? { schedule: payload['schedule'] } : { items: behind, first: '' });
  }
  const from = await since(ctx.db, i, person);
  const work = await workSince(ctx, i, person, from);
  if (!work.items && !work.journal) {
    ctx.log.info('jobs.check.idle', { install: i.id, person, since: from.toISOString() });
    return { install: i.id, person, skipped: `nothing changed since ${from.toISOString()}` };
  }
  const cause: Cause = typeof payload['schedule'] === 'string' ? { schedule: payload['schedule'] } : { items: work.items, first: work.first ?? '', ...(i.trigger.on === 'item' && shippedJob(i.template)?.works ? { keys: work.keys } : {}) };
  return fireInstall(ctx, i, person, cause);
}

/** Why a fire for this install and person may not go now, before any budget: off, removed, or stopped. */
async function notEligible(ctx: AppContext, i: Install, person: string | null): Promise<string | undefined> {
  if (i.removedAt) return 'the install was removed';
  if (!isOn(i, person ?? undefined)) return person ? 'the job is off for its person' : 'the job is off';
  if (await heldWorkspace(ctx.db, i.workspaceId)) return "the space's jobs are stopped";
  return undefined;
}

/**
 * Fires one run of an install for its person (a personal job) or its
 * workspace: keeps the fire and its event in one transaction, unless a
 * budget holds it back, and queues its sending. A fire under a key that
 * fired before is that fire.
 */
export async function fireInstall(ctx: AppContext, i: Install, person: string | null, cause: Cause, key?: string, now = new Date(), waits?: { readonly key: string; readonly job: string }): Promise<Fired> {
  const log = ctx.log.child({ task: 'jobs.fire', install: i.id });
  if (!jobRunner(ctx.config)) return { install: i.id, person, skipped: 'JOB_RUNNER is not set' };
  const why = await notEligible(ctx, i, person);
  if (why) {
    log.info('jobs.fire.skipped', { person, why });
    return { install: i.id, person, skipped: why };
  }
  // A personal job acts as its person, so it waits while the runtime holds no grant for them (VAN-3114); a runtime that cannot say holds nothing back.
  const held = (await installRoom(ctx, i, now)).held ?? (person && (await askGrant(ctx, i.orgId, person)) === 'none' ? WAITS_ON_VISIT : undefined);
  // A job that starts after its person's other job waits for that run to end (VAN-3217); a hold of its own comes first.
  const waitsOn = !held && waits ? waits.key : null;
  const holds = held ?? (waitsOn ? startsAfter(waits!.job) : undefined);
  const ws = (await workspaceById(ctx.db, i.workspaceId))!.slug;
  const address = person ? ((await maybe<{ email: string | null }>(ctx.db, 'select lower(email) as email from users where id = $1', [person]))?.email ?? null) : null;
  if (person && !address) return { install: i.id, person, skipped: 'its person has no sign-in address' };
  const fireId = ulid();
  const run = `job-${i.id}-${fireId.toLowerCase()}`;
  const values = person ? i.people.find((x) => x.user === person)?.values : i.values;
  // A personal run by hand carries its person's day today, as a night's run carries its night's.
  const today = person && 'hand' in cause ? clockIn(await zoneOf(ctx.db, person), now).day : undefined;
  const trigger = 'review' in cause ? { on: 'review', run: cause.review.run, job: cause.review.template, read: `/api/v1/jobs/review/${encodeURIComponent(cause.review.run)}` } : 'hand' in cause ? { on: 'hand', ...(today ? { day: today } : {}), ...(cause.item ? { item: cause.item } : {}), ...(cause.ask ? { ask: cause.ask } : {}) } : 'night' in cause ? { on: 'nightly', at: i.trigger.on === 'nightly' ? i.trigger.at : '', day: cause.night, minute: cause.minute } : 'stale' in cause ? { on: 'stale', ...cause.stale, read: staleRead(cause.stale.change) } : 'plan' in cause ? { on: 'plan', ...cause.plan } : 'released' in cause ? { on: 'released', items: cause.released.items, read: RELEASED_READ } : 'intake' in cause ? { on: 'intake', requests: cause.intake.requests, read: `${INTAKE_READ}?workspace=${encodeURIComponent(ws)}` } : 'showcase' in cause ? { on: 'showcase', ...cause.showcase } : 'guide' in cause ? { on: 'schedule', minute: cause.minute, read: cause.guide.read, pages: cause.guide.pages.map((x) => ({ page: x.page, title: x.title, says: x.says })) } : 'turns' in cause ? { on: 'turns', waiting: cause.turns.waiting } : 'journal' in cause ? { on: 'journal', day: cause.journal } : 'schedule' in cause && i.trigger.on === 'times' ? { on: 'times', minute: cause.schedule } : 'schedule' in cause ? { on: 'schedule', cron: i.trigger.on === 'schedule' ? i.trigger.cron : '', minute: cause.schedule } : { on: 'item', items: cause.items, first: cause.first };
  const subject = `${INSTALLS}/${i.id}`;
  // An install that names the strongest model runs on the one the estate names now.
  const model = i.model === STRONGEST ? (await jobSettings(ctx.db, i.orgId)).strongest : i.model;
  const event = envelope({
    id: fireId,
    source: ctx.config.PUBLIC_URL,
    type: JOB_FIRED,
    subject,
    time: now.toISOString(),
    suite: { actor: 'system:hub', authority: `install:${i.id}`, cause: 'review' in cause ? `review:${cause.review.run}` : 'hand' in cause ? `hand:${cause.hand}` : 'stale' in cause ? `stale:${cause.stale.change}@${cause.stale.version}` : 'plan' in cause ? `plan:${cause.plan.plan}:${cause.plan.look}` : 'released' in cause ? `released:${cause.released.items.map((x) => x.key).join(',')}` : 'intake' in cause ? `intake:${cause.intake.requests.map((x) => `${x.connector}#${x.key}`).join(',')}` : 'showcase' in cause ? `showcase:${cause.showcase.item}@${cause.showcase.version}` : 'guide' in cause ? `guide:${cause.guide.pages.map((x) => x.mark).join(',')}` : 'turns' in cause ? `turns:${cause.turns.newest}` : 'journal' in cause ? `journal:${cause.journal}` : 'night' in cause ? `night:${cause.night}` : 'schedule' in cause ? `schedule:${cause.schedule}` : `items:${cause.first}`, effects: [subject] },
    data: { install: i.id, template: i.template, workspace: ws, mode: i.mode, ...(address ? { person: address } : {}), run, trigger, acts: i.acts, ...(model ? { model } : {}), ...(i.guidance ? { guidance: i.guidance } : {}), ...(i.options.length ? { settings: { ...defaultValues(i.options), ...values } } : {}) },
  });
  const kept = await ctx.db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>('insert into job_fires (id, org_id, install_id, person, run, key, at, cause, held, event, next_at, waits_on) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $7, $11) on conflict (key) do nothing returning id', [fireId, i.orgId, i.id, person, run, key ?? null, now, JSON.stringify(cause), holds ?? null, JSON.stringify(event), waitsOn]);
    if (!rows.length) return false;
    if (!holds) {
      const job = await tx.query<{ id: string }>("insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key) values ($1, $2, 'job-send', '{}'::jsonb, now(), 3, $3) on conflict do nothing returning id", [randomId(), i.orgId, sendKey(i.orgId)]);
      if (job.length) await wakeWorkers(tx);
    }
    return true;
  });
  if (!kept) {
    const was = await maybe<{ run: string; held: string | null }>(ctx.db, 'select run, held from job_fires where key = $1', [key]);
    return { install: i.id, person, ...(was ? { run: was.run } : {}), ...(was?.held ? { held: was.held } : {}) };
  }
  log.info('jobs.fired', { run, person, held: holds ?? null, cause });
  return { install: i.id, person, run, ...(holds ? { held: holds } : {}) };
}
