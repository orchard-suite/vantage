/**
 * An item waits on a run in the catalog (ORC-1019): an approval, or an
 * apply the catalog runs, linked `waits-on` `run:<catalog>#<id>`. The item
 * is blocked until the run ends. The catalog's event that runs ended is a
 * hint: the hub reads each named run that an open item waits on, as the
 * person who linked it, and keeps what it found. A timed net reads every
 * waited run no event ended, and a run it finds ended is a missed event
 * (Orchard decision 1008, point 6). When a run ends, each item that waits
 * on it gets one event saying how, which the estate's broker carries to
 * whoever starts work on it (VAN-6002). A run that ended any way but well
 * goes to the item's owner, with the reason.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { personOf } from '../standards/steward.ts';
import { enqueue } from '../worker/jobs.ts';
import { catalogCall } from './ask.ts';
import { catalogAsk } from './setting.ts';
import type { LinkRel } from '../tracking/state.ts';
import { heldForRuns, queueHeld } from '../events/held-store.ts';
import { tellWaiting, type WaitAsk } from '../tracking/waited.ts';
import { wakePass } from '../tracking/wake.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';

/** The catalog's event that runs ended; its data names them by id. */
export const RUNS_EVENT = 'orrery.runs.ended';

/** A run as a link target: `run:<catalog>#<id>`. */
const RUN = /^run:([a-z][a-z0-9-]{0,40})#([A-Za-z0-9_-]{1,100})$/;

export const isRunTarget = (t: string): boolean => t.startsWith('run:');

/** A kept run target's id. */
export const runIdOf = (kept: string): string | undefined => RUN.exec(kept)?.[2];

/** A run's ends: well, or any other way. */
export const ENDED_WELL: ReadonlySet<string> = new Set(['succeeded']);
export const ENDED: ReadonlySet<string> = new Set(['succeeded', 'failed', 'unknown', 'declined', 'cancelled', 'returned']);

/** What the hub asks when a run did not end well (VAN-3147). */
export const RUN_ASK: WaitAsk = {
  header: 'A job it waited on did not finish',
  why: 'This item waits on that job, and cannot go on until you say what follows.',
  before: 'This item asked another system to do a job for it, and waited. The job ended without doing what was asked.',
  silent: 'With no answer, nothing is asked for again and this item keeps waiting.',
  choices: [
    { label: 'Ask for it again', line: 'Sends the same request again, unchanged. Right when what stopped it is fixed now.', then: 'Your agents read your answer the next time one starts, and send the request again.' },
    { label: 'Change the work', line: 'An agent changes the request so the reason above no longer stops it, then sends it. Right when the request itself was wrong.', then: 'Your agents read your answer the next time one starts, and change the item before they ask again.' },
  ],
  follows: 'What follows is yours to say: ask for it again, or change the work.',
  linkWord: 'See the job',
  noReason: 'The other system gave no reason.',
  said: 'The other system said',
  whatWord: 'It asked for',
  agents: 'Find why in the system the run called (its logs, its correlation id), and fix what you can. Ask the owner only for a decision that is theirs, with your pick (VAN-3162).',
};

/** The header the hub asks what follows with, when the action that fulfils a request did not finish. */
export const FULFIL_HEAD = 'Its action did not finish';
/** The answer that starts that action once more. */
export const START_AGAIN = 'Start it again';

/** What the hub asks when the action that fulfils a request did not end well (VAN-3163 point 6): the request is open, and whoever asked still waits. */
export const FULFIL_ASK: WaitAsk = {
  header: FULFIL_HEAD,
  why: 'Whoever asked still waits, and nothing is working on their request.',
  before: 'You took this request on, and an action in Orrery started to do what it asks. The action ended without doing it.',
  silent: 'With no answer, the request stays Under way and nothing works on it.',
  choices: [
    { label: START_AGAIN, line: 'Right when what stopped it is fixed now. Change the request first if what it asks for was wrong.', then: 'The hub starts the action again at once, in your name.' },
    { label: 'Do it another way', line: 'Say how in the box below. The action is not started again.', then: 'Your agents read your answer the next time one starts, and do it your way. To end it yourself, resolve or decline the request.' },
  ],
  follows: 'What follows is yours to say: start it again, or do it another way.',
  linkWord: 'See the run',
  noReason: 'Orrery gave no reason.',
  said: 'Orrery said',
  whatWord: 'It asked for',
  agents: 'Find why in the system the action called, and fix what you can. Then accept the request again, with the move that accepted it: that starts the action once more. Ask the owner only for a decision that is theirs, with your pick (VAN-3162).',
};

/** The kept form of a run a caller names; only an item's wait may name one, and only one the catalog shows its caller: the hub reads it as them, and never hears the end of one it cannot read. */
export async function runTarget(ctx: AppContext, p: Principal, rel: LinkRel, target: string): Promise<string> {
  if (rel !== 'waits-on') throw badRequest(`a run in the catalog is only ever waited on; a ${rel} link names something else (guide#waiting-on-a-run)`);
  const setting = catalogAsk(ctx.config);
  if (!setting) throw badRequest('this hub reads no catalog, so an item cannot wait on a run there (CATALOG_ASK)');
  const m = RUN.exec(target.trim());
  if (!m) throw badRequest('a run is run:<catalog>#<id>, such as run:orrery#635b22f5194e: the id its page or infra apply names (guide#waiting-on-a-run)');
  const person = await personOf(ctx.db, p);
  await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/action-runs/${encodeURIComponent(m[2]!)}?for=${encodeURIComponent(person)}`).catch((err: unknown) => {
    if (err instanceof HttpError && err.status === 404) throw badRequest(`the catalog shows you no run ${m[2]}, so the hub would never hear it end: name a run you can open in it (guide#waiting-on-a-run)`);
    // A catalog that did not answer says nothing of the run: the hub reads it again on its net.
    ctx.log.warn('catalog.run.unchecked', { run: m[2]!, error: (err as Error).message });
  });
  return `run:${m[1]}#${m[2]}`;
}

/** A run as last read. */
export interface KeptRun {
  readonly run_id: string;
  readonly state: string | null;
  readonly title: string | null;
  readonly link: string | null;
  readonly decider: string | null;
  readonly reason: string | null;
  readonly ended_at: Date | null;
  readonly error: string | null;
}

/** The runs an item waits on that have not ended, as last read; a run never read is there with nothing known of it. */
export async function runsWaitedOn(db: Db, orgId: string, links: readonly { readonly rel: LinkRel; readonly target: string }[]): Promise<{ target: string; run: KeptRun | undefined }[]> {
  const targets = links.filter((l) => l.rel === 'waits-on' && isRunTarget(l.target)).map((l) => l.target);
  if (!targets.length) return [];
  const ids = targets.map((t) => runIdOf(t) ?? '');
  const rows = await db.query<KeptRun>('select run_id, state, title, link, decider, reason, ended_at, error from catalog_runs where org_id = $1 and run_id = any($2::text[])', [orgId, ids]);
  const by = new Map(rows.map((r) => [r.run_id, r]));
  return targets.map((target) => ({ target, run: by.get(runIdOf(target) ?? '') })).filter((x) => !x.run?.ended_at);
}

/** A waited run in one line, as a card and a next turn say it. */
export function runText(w: { target: string; run: KeptRun | undefined }): string {
  const r = w.run;
  if (!r || !r.state) return `${w.target}, not read from the catalog yet`;
  if (r.error) return `${w.target}, which the catalog cannot show: ${r.error}`;
  const what = r.title ? `${w.target} (${r.title})` : w.target;
  return r.state === 'awaiting' ? `${what}, waiting for ${r.decider ?? 'its approver'} to decide it` : `${what}, ${r.state}`;
}

/** Why a read is made: only the net's finds a missed event. */
export type RunCause = 'event' | 'net' | 'linked';

export const runCause = (v: unknown): RunCause => (v === 'net' || v === 'linked' ? v : 'event');

/** Queues one read of a run; a read already queued for it is the same read. */
export function queueRunRead(db: Db, orgId: string, runId: string, cause: RunCause): Promise<string | undefined> {
  return enqueue(db, { orgId, kind: 'catalog-run', payload: { run: runId, cause }, dedupeKey: `catalog-run:${orgId}:${runId}` });
}

/** How long after a yes the hub reads its run: straight after the act the catalog can still say it waits. */
const DECIDED_READ_MS = 5_000;

/** A run an item waits on no longer waits on a person who could decide it, so no page says it waits for their yes. The read that follows says where it truly stands: at work, or waiting on the next approver. Its key is its own, so it never holds back the read of the run's end. */
export async function runDecided(db: Db, orgId: string, runId: string): Promise<void> {
  const kept = await db.query("update catalog_runs set state = 'decided', decider = null where org_id = $1 and run_id = $2 and ended_at is null and state = 'awaiting' returning run_id", [orgId, runId]);
  if (kept.length) await enqueue(db, { orgId, kind: 'catalog-run', payload: { run: runId, cause: 'linked' }, runAt: new Date(Date.now() + DECIDED_READ_MS), dedupeKey: `catalog-run-decided:${orgId}:${runId}` });
}

/** A link of an item the hub reads its run for: a run it waits on, or the run of the action that fulfils it, which only the hub names. */
const NAMES_RUN = "l.rel in ('waits-on', 'proof') and l.target like 'run:%'";

/** The open items that wait on a run, with the person who linked each, and whether the run is the work of the item: the action that fulfils a request. */
async function waiters(db: Db, orgId: string, runId: string): Promise<{ id: string; key: string; target: string; person: string | null; actor: string | null; fulfils: boolean }[]> {
  return db.query(
    `select i.id, i.key, l.target,
       (select u.email from item_events e join users u on u.id = e.actor_id where e.item_id = i.id and e.type = 'linked' and e.data ->> 'target' = l.target order by e.position desc limit 1) as person,
       (select e.actor_id from item_events e where e.item_id = i.id and e.type = 'linked' and e.data ->> 'target' = l.target order by e.position desc limit 1) as actor,
       bool_or(l.rel = 'proof') as fulfils
     from item_links l join items i on i.id = l.item_id
     where i.org_id = $1 and ${NAMES_RUN} and split_part(l.target, '#', 2) = $2 and i.class not in ('done', 'parked') group by i.id, i.key, l.target order by i.key`,
    [orgId, runId],
  );
}

const RunSchema = z.object({ id: z.string(), action: z.string().default(''), state: z.string(), entityTitle: z.string().nullish(), label: z.string().nullish(), link: z.string().nullish(), summary: z.string().nullish(), decidedBy: z.string().nullish(), inputTitles: z.record(z.string(), z.string()).nullish(), canDecide: z.boolean().optional(), log: z.array(z.object({ message: z.string() }).loose()).default([]) }).loose();

/** What a run asked for, in plain words: its action, on what, with the titles of its inputs, and who approved it (VAN-3162). */
export function askedFor(run: Pick<z.output<typeof RunSchema>, 'action' | 'entityTitle' | 'inputTitles' | 'decidedBy'>): string | undefined {
  if (!run.action) return undefined;
  const inputs = Object.values(run.inputTitles ?? {}).filter(Boolean);
  return `${run.action}${run.entityTitle ? ` on ${run.entityTitle}` : ''}${inputs.length ? ` (${inputs.join(', ')})` : ''}${run.decidedBy ? `, approved by ${run.decidedBy}` : ''}`;
}

/** What one read did: whether the run ended now, and whether the net found an end no event named. */
export interface RunRead {
  readonly ended: boolean;
  readonly missed: boolean;
  readonly items: number;
}

const askOf = (w: { readonly fulfils: boolean }): WaitAsk => (w.fulfils ? FULFIL_ASK : RUN_ASK);

/** Who took on the request a run fulfils: whoever accepted it, in whose name the run was linked. */
const takerOf = (w: { readonly fulfils: boolean; readonly actor: string | null }): string | undefined => (w.fulfils ? (w.actor ?? undefined) : undefined);

const NOTHING: RunRead = { ended: false, missed: false, items: 0 };

/** Reads one run from the catalog as the person who linked it, keeps it, and when it ended now, tells each item that waits on it. */
export async function readRun(ctx: AppContext, orgId: string, runId: string, cause: RunCause): Promise<RunRead> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return NOTHING;
  const log = ctx.log.child({ task: 'catalog.run', run: runId });
  const items = await waiters(ctx.db, orgId, runId);
  const person = items.find((w) => w.person)?.person;
  if (!items.length || !person) return NOTHING;
  const kept = await maybe<KeptRun & { heard_at: Date | null; asked: string | null }>(ctx.db, 'select run_id, state, title, link, decider, reason, ended_at, error, heard_at, asked from catalog_runs where org_id = $1 and run_id = $2', [orgId, runId]);
  if (kept?.ended_at) return NOTHING;
  let run: z.output<typeof RunSchema>;
  try {
    run = RunSchema.parse(await catalogCall(ctx, orgId, setting, 'GET', `/v1/action-runs/${encodeURIComponent(runId)}?for=${encodeURIComponent(person.toLowerCase())}`));
  } catch (err) {
    const error = err instanceof HttpError && err.status === 404 ? `${person} may not see it, or it is gone` : (err as Error).name === 'TimeoutError' ? 'the catalog did not answer in time' : (err as Error).message;
    log.warn('catalog.run.failed', { cause, error });
    await ctx.db.query(
      `insert into catalog_runs (org_id, run_id, error) values ($1, $2, $3) on conflict (org_id, run_id) do update set error = excluded.error, read_at = now()`,
      [orgId, runId, error],
    );
    // Not there on two reads: no event will ever end it, so the wait ends here, and what follows is work or a question like any end that went wrong.
    if (!(err instanceof HttpError && err.status === 404 && cause === 'net' && kept?.error)) return NOTHING;
    await ctx.db.query("update catalog_runs set state = 'unseen', reason = error, ended_at = now() where org_id = $1 and run_id = $2", [orgId, runId]);
    for (const w of items) await tellWaiting(ctx, orgId, w.id, { type: 'waited', target: w.target, state: 'unseen', well: false, reason: error }, askOf(w), kept.asked ?? undefined, takerOf(w));
    await wakePass(ctx, orgId);
    return { ended: true, missed: false, items: items.length };
  }
  const ended = ENDED.has(run.state);
  // A run names its action by id; the hub kept the title of one it started itself.
  const action = kept?.asked ?? run.action;
  const title = run.entityTitle ? `${action} on ${run.entityTitle}` : action || null;
  const reason = ended && !ENDED_WELL.has(run.state) ? (run.summary ?? run.log.at(-1)?.message ?? null) : null;
  const decider = run.state === 'awaiting' && run.canDecide ? person : null;
  await ctx.db.query(
    `insert into catalog_runs (org_id, run_id, state, title, link, decider, reason, ended_at, heard_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (org_id, run_id) do update set state = excluded.state, title = excluded.title, link = excluded.link, decider = excluded.decider, reason = excluded.reason, ended_at = excluded.ended_at, heard_at = coalesce(catalog_runs.heard_at, excluded.heard_at), error = null, read_at = now()`,
    [orgId, runId, run.state, title, run.link ?? null, decider, reason, ended ? new Date() : null, cause === 'event' ? new Date() : null],
  );
  log.info('catalog.run.read', { cause, state: run.state, ended, items: items.length });
  if (!ended) {
    // The run moved with no event on the item, so the pages of whoever linked it are told.
    if (kept && kept.state !== run.state) for (const id of new Set(items.flatMap((w) => (w.actor ? [w.actor] : [])))) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, id), '{"items":true}');
    return { ended: false, missed: false, items: items.length };
  }
  // An end the net found that no event named first.
  const missed = cause === 'net' && !kept?.heard_at;
  if (missed) log.warn('catalog.run.missed', { state: run.state });
  const what = askedFor({ ...run, action });
  for (const w of items) await tellWaiting(ctx, orgId, w.id, { type: 'waited', target: w.target, state: run.state, well: ENDED_WELL.has(run.state), ...(reason ? { reason } : {}), ...(run.link ? { link: run.link } : {}) }, askOf(w), what, takerOf(w));
  // The session that waited on it is woken now, not on the next pass (ORC-1021).
  await wakePass(ctx, orgId);
  return { ended: true, missed, items: items.length };
}

/** The catalog's event: a read for each named run that an open item waits on and that has not ended. Answers how many reads it queued. */
export async function hearRuns(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<number> {
  if (!catalogAsk(ctx.config) || !ids.length) return 0;
  const waited = await ctx.db.query<{ id: string }>(
    `select distinct r.id from unnest($2::text[]) as r(id) where exists (select 1 from item_links l join items i on i.id = l.item_id where i.org_id = $1 and ${NAMES_RUN} and split_part(l.target, '#', 2) = r.id and i.class not in ('done', 'parked'))
       and not exists (select 1 from catalog_runs cr where cr.org_id = $1 and cr.run_id = r.id and cr.ended_at is not null)`,
    [orgId, [...new Set(ids)]],
  );
  for (const r of waited) await queueRunRead(ctx.db, orgId, r.id, 'event');
  if (await heldForRuns(ctx.db, orgId, ids)) await queueHeld(ctx.db, orgId);
  return waited.length;
}

/** How long a run read stays fresh before the net reads it again. */
const FRESH_SECONDS = 120;

/** The net: reads every run an open item waits on that has not ended and was not read lately; answers how many it read and the ends no event named. */
export async function runsNet(ctx: AppContext, orgId: string): Promise<{ readonly read: number; readonly missed: number }> {
  const due = await ctx.db.query<{ id: string }>(
    `select distinct split_part(l.target, '#', 2) as id from item_links l join items i on i.id = l.item_id
       left join catalog_runs r on r.org_id = i.org_id and r.run_id = split_part(l.target, '#', 2)
     where i.org_id = $1 and ${NAMES_RUN} and i.class not in ('done', 'parked')
       and r.ended_at is null and (r.read_at is null or r.read_at < now() - make_interval(secs => $2))`,
    [orgId, FRESH_SECONDS],
  );
  let missed = 0;
  for (const r of due) if ((await readRun(ctx, orgId, r.id, 'net')).missed) missed++;
  if (missed) ctx.log.warn('catalog.runs.net', { orgId, read: due.length, missed });
  return { read: due.length, missed };
}

/** The organizations with an open item that waits on a run. */
export async function waitingOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>(`select distinct i.org_id from item_links l join items i on i.id = l.item_id where ${NAMES_RUN} and i.class not in ('done', 'parked')`)).map((r) => r.org_id);
}

/** A run's id from its page in the catalog, as an approval names it. */
export const runIdOfPage = (url: string | undefined): string | undefined => (url ? /\/actions\/runs\/([A-Za-z0-9_-]{1,100})$/.exec(url)?.[1] : undefined);

/** The open items that wait on each of these runs, by run id: an Inbox row names the work its approval frees. */
export async function itemsWaitingOn(db: Db, orgId: string, runIds: readonly string[]): Promise<Map<string, { key: string; title: string }[]>> {
  const out = new Map<string, { key: string; title: string }[]>();
  if (!runIds.length) return out;
  const rows = await db.query<{ run: string; key: string; title: string }>(
    `select split_part(l.target, '#', 2) as run, i.key, i.title from item_links l join items i on i.id = l.item_id
     where i.org_id = $1 and ${NAMES_RUN} and split_part(l.target, '#', 2) = any($2::text[]) and i.class not in ('done', 'parked') order by i.key`,
    [orgId, [...runIds]],
  );
  for (const r of rows) out.set(r.run, [...(out.get(r.run) ?? []), { key: r.key, title: r.title }]);
  return out;
}
