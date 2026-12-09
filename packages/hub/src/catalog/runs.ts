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
import { maybe } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { enqueue } from '../worker/jobs.ts';
import { catalogCall } from './ask.ts';
import { catalogAsk } from './setting.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { kindById } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { QUESTION_MAX, type EventData, type LinkRel } from '../tracking/state.ts';
import { hubAsks } from '../tracking/questions.ts';
import { clip } from '../tracking/notices.ts';
import { wakePass } from '../tracking/wake.ts';

/** The catalog's event that runs ended; its data names them by id. */
export const RUNS_EVENT = 'orrery.runs.ended';

/** A run as a link target: `run:<catalog>#<id>`. */
const RUN = /^run:([a-z][a-z0-9-]{0,40})#([A-Za-z0-9_-]{1,100})$/;

export const isRunTarget = (t: string): boolean => t.startsWith('run:');

/** A kept run target's id. */
export const runIdOf = (kept: string): string | undefined => RUN.exec(kept)?.[2];

/** A run's ends: well, or any other way. */
const ENDED_WELL = new Set(['succeeded']);
const ENDED = new Set(['succeeded', 'failed', 'unknown', 'declined', 'cancelled', 'returned']);

/** How a run that did not end well ended, in words. */
/** The answers the owner of an item whose run did not end well picks from. */
/** What the hub asks when a run did not end well (VAN-3147): it has no view to recommend, so it marks no pick. */
const RUN_ASK = {
  header: 'The run did not end well',
  why: 'This item waits on that run, and cannot go on until you say what follows.',
  choices: [
    { label: 'Ask for it again', line: 'Sends the same request to the catalog again.' },
    { label: 'Change the work', line: 'An agent changes what the item asks for, then asks again.' },
  ],
} as const;

const ENDING: Readonly<Record<string, string>> = { failed: 'failed', unknown: 'ended and its runner could not say how', declined: 'was declined', cancelled: 'was cancelled', returned: 'was sent back' };

/** The kept form of a run a caller names; only an item's wait may name one, and only on a hub that reads a catalog. */
export function runTarget(config: { readonly CATALOG_ASK?: string | undefined }, rel: LinkRel, target: string): string {
  if (rel !== 'waits-on') throw badRequest(`a run in the catalog is only ever waited on; a ${rel} link names something else (guide#waiting-on-a-run)`);
  if (!catalogAsk(config)) throw badRequest('this hub reads no catalog, so an item cannot wait on a run there (CATALOG_ASK)');
  const m = RUN.exec(target.trim());
  if (!m) throw badRequest('a run is run:<catalog>#<id>, such as run:orrery#635b22f5194e: the id its page or infra apply names (guide#waiting-on-a-run)');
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

/** The open items that wait on a run, with the person who linked each. */
async function waiters(db: Db, orgId: string, runId: string): Promise<{ id: string; key: string; target: string; person: string | null }[]> {
  return db.query(
    `select i.id, i.key, l.target,
       (select u.email from item_events e join users u on u.id = e.actor_id where e.item_id = i.id and e.type = 'linked' and e.data ->> 'target' = l.target order by e.position desc limit 1) as person
     from item_links l join items i on i.id = l.item_id
     where i.org_id = $1 and l.rel = 'waits-on' and l.target like 'run:%' and split_part(l.target, '#', 2) = $2 and i.class not in ('done', 'parked') order by i.key`,
    [orgId, runId],
  );
}

const RunSchema = z.object({ id: z.string(), action: z.string().default(''), state: z.string(), entityTitle: z.string().nullish(), label: z.string().nullish(), link: z.string().nullish(), summary: z.string().nullish(), decidedBy: z.string().nullish(), canDecide: z.boolean().optional(), log: z.array(z.object({ message: z.string() }).loose()).default([]) }).loose();

/** What one read did: whether the run ended now, and whether the net found an end no event named. */
export interface RunRead {
  readonly ended: boolean;
  readonly missed: boolean;
  readonly items: number;
}

const NOTHING: RunRead = { ended: false, missed: false, items: 0 };

/** Reads one run from the catalog as the person who linked it, keeps it, and when it ended now, tells each item that waits on it. */
export async function readRun(ctx: AppContext, orgId: string, runId: string, cause: RunCause): Promise<RunRead> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return NOTHING;
  const log = ctx.log.child({ task: 'catalog.run', run: runId });
  const items = await waiters(ctx.db, orgId, runId);
  const person = items.find((w) => w.person)?.person;
  if (!items.length || !person) return NOTHING;
  const kept = await maybe<KeptRun & { heard_at: Date | null }>(ctx.db, 'select run_id, state, title, link, decider, reason, ended_at, error, heard_at from catalog_runs where org_id = $1 and run_id = $2', [orgId, runId]);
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
    return NOTHING;
  }
  const ended = ENDED.has(run.state);
  const title = run.entityTitle ? `${run.action} on ${run.entityTitle}` : run.action || null;
  const reason = ended && !ENDED_WELL.has(run.state) ? (run.summary ?? run.log.at(-1)?.message ?? null) : null;
  const decider = run.state === 'awaiting' && run.canDecide ? person : null;
  await ctx.db.query(
    `insert into catalog_runs (org_id, run_id, state, title, link, decider, reason, ended_at, heard_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (org_id, run_id) do update set state = excluded.state, title = excluded.title, link = excluded.link, decider = excluded.decider, reason = excluded.reason, ended_at = excluded.ended_at, heard_at = coalesce(catalog_runs.heard_at, excluded.heard_at), error = null, read_at = now()`,
    [orgId, runId, run.state, title, run.link ?? null, decider, reason, ended ? new Date() : null, cause === 'event' ? new Date() : null],
  );
  log.info('catalog.run.read', { cause, state: run.state, ended, items: items.length });
  if (!ended) return { ended: false, missed: false, items: items.length };
  // An end the net found that no event named first.
  const missed = cause === 'net' && !kept?.heard_at;
  if (missed) log.warn('catalog.run.missed', { state: run.state });
  for (const w of items) await tellItem(ctx, orgId, w.id, { type: 'waited', target: w.target, state: run.state, well: ENDED_WELL.has(run.state), ...(reason ? { reason } : {}), ...(run.link ? { link: run.link } : {}) });
  // The session that waited on it is woken now, not on the next pass (ORC-1021).
  await wakePass(ctx, orgId);
  return { ended: true, missed, items: items.length };
}

/** One event on an item that waits on a run: how the run ended; one that did not end well asks the item's owner what follows, with the reason and the run's link (VAN-3137, VANR-380). */
async function tellItem(ctx: AppContext, orgId: string, itemId: string, data: Extract<EventData, { type: 'waited' }>): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    const before = await stateById(tx, itemId, true);
    if (!before || before.class === 'done' || before.class === 'parked') return;
    const kind = await kindById(tx, before.kindId);
    if (!kind) return;
    const members = await membersOf(tx, orgId, kind.definition);
    const named = (x: typeof before) => namedBy(kind.definition, x, members);
    const ran = data.well ? `ended well` : ENDING[data.state] ?? `ended ${data.state}`;
    const s = await append(tx, { orgId, itemId, before, data, actor: HUB, key: undefined, answer: `${before.key}: ${data.target} ${ran}`, named });
    if (data.well) return;
    const link = data.link ? ` [Its run](${data.link}).` : '';
    const ask = '\n\nWhat follows is yours to say: ask for it again, or change the work.';
    const reason = clip(data.reason ?? 'The catalog gave no reason.', QUESTION_MAX - data.target.length - ran.length - link.length - ask.length - 8);
    const asked = await hubAsks(tx, orgId, s, kind.definition, `**${data.target} ${ran}.** ${reason}${link}${ask}`, named, RUN_ASK);
    // An item with nobody to ask keeps the word as a note.
    if (asked === s) await append(tx, { orgId, itemId, before: s, data: { type: 'noted', text: `**${data.target} ${ran}.** ${data.reason ?? 'The catalog gave no reason.'}${link}` }, actor: HUB, key: undefined, answer: `${before.key}: noted`, named });
  });
}

/** The catalog's event: a read for each named run that an open item waits on and that has not ended. Answers how many reads it queued. */
export async function hearRuns(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<number> {
  if (!catalogAsk(ctx.config) || !ids.length) return 0;
  const waited = await ctx.db.query<{ id: string }>(
    `select distinct r.id from unnest($2::text[]) as r(id) where exists (select 1 from item_links l join items i on i.id = l.item_id where i.org_id = $1 and l.rel = 'waits-on' and l.target like 'run:%' and split_part(l.target, '#', 2) = r.id and i.class not in ('done', 'parked'))
       and not exists (select 1 from catalog_runs cr where cr.org_id = $1 and cr.run_id = r.id and cr.ended_at is not null)`,
    [orgId, [...new Set(ids)]],
  );
  for (const r of waited) await queueRunRead(ctx.db, orgId, r.id, 'event');
  return waited.length;
}

/** How long a run read stays fresh before the net reads it again. */
const FRESH_SECONDS = 120;

/** The net: reads every run an open item waits on that has not ended and was not read lately; answers how many it read and the ends no event named. */
export async function runsNet(ctx: AppContext, orgId: string): Promise<{ readonly read: number; readonly missed: number }> {
  const due = await ctx.db.query<{ id: string }>(
    `select distinct split_part(l.target, '#', 2) as id from item_links l join items i on i.id = l.item_id
       left join catalog_runs r on r.org_id = i.org_id and r.run_id = split_part(l.target, '#', 2)
     where i.org_id = $1 and l.rel = 'waits-on' and l.target like 'run:%' and i.class not in ('done', 'parked')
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
  return (await db.query<{ org_id: string }>("select distinct i.org_id from item_links l join items i on i.id = l.item_id where l.rel = 'waits-on' and l.target like 'run:%' and i.class not in ('done', 'parked')")).map((r) => r.org_id);
}

/** A run's id from its page in the catalog, as an approval names it. */
export const runIdOfPage = (url: string | undefined): string | undefined => (url ? /\/actions\/runs\/([A-Za-z0-9_-]{1,100})$/.exec(url)?.[1] : undefined);

/** The open items that wait on each of these runs, by run id: an Inbox row names the work its approval frees. */
export async function itemsWaitingOn(db: Db, orgId: string, runIds: readonly string[]): Promise<Map<string, { key: string; title: string }[]>> {
  const out = new Map<string, { key: string; title: string }[]>();
  if (!runIds.length) return out;
  const rows = await db.query<{ run: string; key: string; title: string }>(
    `select split_part(l.target, '#', 2) as run, i.key, i.title from item_links l join items i on i.id = l.item_id
     where i.org_id = $1 and l.rel = 'waits-on' and l.target like 'run:%' and split_part(l.target, '#', 2) = any($2::text[]) and i.class not in ('done', 'parked') order by i.key`,
    [orgId, [...runIds]],
  );
  for (const r of rows) out.set(r.run, [...(out.get(r.run) ?? []), { key: r.key, title: r.title }]);
  return out;
}
