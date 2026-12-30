/**
 * An item waits on a release or a pipeline: linked `waits-on`
 * `release:<host/owner/name>@<sha>` or `pipeline:<host/owner/name>@<sha>`,
 * in any repository a git connector of the organization reads. Its agent
 * ends its turn, and the hub wakes the same session when the release that
 * carries the commit is out, or the pipeline ends, well or not, however
 * long that takes. The hub holds no forge credential: the connector reads
 * where each commit stands on its runs, one queued when the wait is
 * linked, one on each push the forge tells of, and one from a timed net
 * while a wait is open. The rules that end a wait are here, so no wait is
 * left that nothing would end: a repository no connector reads any more,
 * and a connector that cannot read it, end it too, with why. An item
 * reported done keeps its wait: its release is still to come, and its
 * session still waits for it.
 */
import type { Changes, Ship } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { orgSources, type SourceRow } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import type { LinkRel } from './state.ts';
import { parseShipTarget, shipTarget, shipWords, type ShipTarget } from './ship-target.ts';
import { tellWaiting, type WaitAsk } from './waited.ts';
import { wakePass } from './wake.ts';

const GUIDE = 'guide#waiting-on-a-release-or-a-pipeline';

/** How long after the wait is linked no pipeline at all means none will run, and how long after a pipeline passed a release that did not come will not. */
const QUIET_MS = 60 * 60 * 1000;

/** How long an open wait goes unread before it ends: one the hub's own runs should have read, and one a runner elsewhere reads. */
const UNREAD_MS = { hub: 60 * 60 * 1000, elsewhere: 24 * 60 * 60 * 1000 };

/** What the hub asks when the wait did not end well and nobody works the item. */
export const SHIP_ASK: WaitAsk = {
  header: 'A release it waited on did not come',
  why: 'This item waits on that release or its checks, and cannot go on until you say what follows.',
  before: 'This item waited for a change to be built and released. That ended without the release.',
  silent: 'With no answer, this item keeps waiting.',
  choices: [
    { label: 'Fix it and try again', line: 'An agent finds what stopped it, fixes that, and releases again.', then: 'Your agents read your answer the next time one starts, and fix what stopped it.' },
    { label: 'Leave it for now', line: 'Nothing is done until you come back to it.', then: 'The item stays as it is.' },
  ],
  follows: 'What follows is yours to say: fix it and try again, or leave it for now.',
  linkWord: 'See the pipeline',
  noReason: 'The forge gave no reason.',
  said: 'Why',
  whatWord: 'It waited for',
  agents: 'Read the failed job, fix the cause, land the fix, and link the wait again on the new commit. Link the same one again when a person has to press something first.',
};

/** The git connector that reads a repository, one the hub runs before one a runner elsewhere does. */
async function readerOf(ctx: AppContext, orgId: string, repository: string): Promise<SourceRow | undefined> {
  const reads = (await orgSources(ctx.db, orgId)).filter((s) => {
    const kind = ctx.connectors.get(s.connector);
    if (!kind?.readsRepository || !kind.followCommits) return false;
    const parsed = kind.configSchema.safeParse(s.config);
    return parsed.success && kind.readsRepository(parsed.data, repository);
  });
  for (const s of reads) if ((await runRefusal(s, ctx)) === undefined) return s;
  return reads.find((s) => s.enabled && s.every_minutes === null);
}

/** The kept form of a release or a pipeline a caller names; only an item's wait may name one, in a repository the hub reads. */
export async function shipWaitTarget(ctx: AppContext, orgId: string, rel: LinkRel, t: ShipTarget): Promise<string> {
  if (rel !== 'waits-on') throw badRequest(`a ${t.what} is ${t.what === 'pipeline' ? 'proof, or ' : ''}waited on, by its commit; a ${rel} link names something else (${GUIDE})`);
  if (!(await readerOf(ctx, orgId, t.repository))) throw badRequest(`no git connector that runs reads ${t.repository}, so the hub would never see its ${t.what}: connect the repository first, or wait for it in a background command of yours (${GUIDE})`);
  return shipTarget(t);
}

/** Opens a wait, or opens it again after it ended; answers whether it had ended, so the link is made anew. */
export async function openShipWait(db: Db, orgId: string, itemId: string, t: ShipTarget): Promise<{ readonly again: boolean }> {
  const had = await db.query<{ ended_at: Date | null }>('select ended_at from ship_waits where item_id = $1 and target = $2', [itemId, shipTarget(t)]);
  await db.query(
    `insert into ship_waits (item_id, target, org_id, repository, sha) values ($1, $2, $3, $4, $5)
       on conflict (item_id, target) do update set state = null, link = null, asked_at = now(), read_at = null, ended_at = null where ship_waits.ended_at is not null`,
    [itemId, shipTarget(t), orgId, t.repository, t.sha],
  );
  return { again: !!had[0]?.ended_at };
}

/** Queues the read that answers a wait: the connector's run, now, when the hub runs it. */
export async function readShipSoon(ctx: AppContext, orgId: string, repository: string): Promise<void> {
  const source = await readerOf(ctx, orgId, repository);
  if (source && (await runRefusal(source, ctx)) === undefined) await queueConnectorRun(ctx, source, { trigger: 'event', who: 'wait' });
}

/** How many days the wait of an item already done is followed: long past any release, and short of a commit that never lands. */
const DONE_DAYS = 7;

/** A wait nothing ended yet. An item is often reported done before its release is out, so being done never closes its wait; being set aside does. */
const OPEN = `from ship_waits s join items i on i.id = s.item_id
  where s.ended_at is null and (i.class not in ('done', 'parked') or (i.class = 'done' and s.asked_at > now() - interval '${DONE_DAYS} days')) and exists (select 1 from item_links l where l.item_id = s.item_id and l.rel = 'waits-on' and l.target = s.target)`;

interface OpenWait {
  readonly item_id: string;
  readonly target: string;
  readonly repository: string;
  readonly sha: string;
  readonly asked_at: Date;
  readonly read_at: Date | null;
}

const openWaits = (db: Db, orgId: string): Promise<OpenWait[]> => db.query<OpenWait>(`select s.item_id, s.target, s.repository, s.sha, s.asked_at, s.read_at ${OPEN} and s.org_id = $1 order by s.asked_at limit 500`, [orgId]);

/** The commits this connector is asked to follow, as host/owner/name@sha: each an item waits on, in a repository it reads. */
export async function shipsFor(db: Db, orgId: string, reads: (repository: string) => boolean): Promise<string[]> {
  return [...new Set((await openWaits(db, orgId)).filter((w) => reads(w.repository)).map((w) => `${w.repository}@${w.sha}`))];
}

/** How a wait stands: still open, in a few words, or ended, well or not. */
export type ShipStand = { readonly open: string; readonly link?: string } | { readonly ended: string; readonly well: boolean; readonly reason?: string; readonly link?: string };

type Pipeline = NonNullable<Ship['pipeline']>;

function broke(p: Pipeline): ShipStand {
  const name = p.name ? `${p.name}, ` : '';
  const jobs = p.failed?.length ? `, in ${p.failed.join(', ')}` : '';
  return { ended: p.state, well: false, reason: `pipeline ${name}run ${p.id}, ${p.state === 'failed' ? `failed${jobs}` : 'was stopped before it finished'}`, ...(p.url ? { link: p.url } : {}) };
}

const stopped = (p: Pipeline): boolean => p.state === 'failed' || p.state === 'cancelled';
const runs = (p: Pipeline): ShipStand => ({ open: p.held ? 'its pipeline waits for a person to press on' : 'its pipeline is running', ...(p.url ? { link: p.url } : {}) });

/** What a read of the forge says of one wait. */
export function shipStand(what: ShipTarget['what'], s: Ship, askedAt: Date, now: Date): ShipStand {
  const quiet = now.getTime() - askedAt.getTime() >= QUIET_MS;
  if (s.refused) return { ended: 'gone', well: false, reason: s.refused };
  if (what === 'pipeline') {
    const p = s.pipeline;
    if (p?.state === 'passed') return { ended: 'passed', well: true, ...(p.url ? { link: p.url } : {}) };
    if (p) return stopped(p) ? broke(p) : runs(p);
    if (s.hidden) return { ended: 'gone', well: false, reason: s.hidden };
    return quiet ? { ended: 'gone', well: false, reason: 'no pipeline ran for it in the hour since the wait was linked' } : { open: 'no pipeline has started for it yet' };
  }
  if (s.release) return { ended: 'released', well: true, reason: `${s.release.tag} carries it` };
  if (!s.releases) return { ended: 'gone', well: false, reason: 'the connector reads no releases for this repository; wait on its pipeline instead' };
  // A later commit's pipeline may bring the release too, so the newest that carries it is the one that counts.
  const p = s.newest ?? s.pipeline;
  if (p && stopped(p)) return broke(p);
  if (!s.landed) return p?.state === 'running' ? runs(p) : { open: 'its commit has not landed yet' };
  if (p?.state === 'running') return runs(p);
  if (p?.at && now.getTime() - new Date(p.at).getTime() >= QUIET_MS) return { ended: 'gone', well: false, reason: 'its pipeline passed over an hour ago and no release carries it, so its commit may be one that cuts none', ...(p.url ? { link: p.url } : {}) };
  return { open: 'it landed, and no release carries it yet' };
}

/** Keeps where one wait stands, and when it ended, tells the item that waited. */
async function keep(ctx: AppContext, orgId: string, w: OpenWait, stand: ShipStand): Promise<boolean> {
  const over = 'ended' in stand;
  const mine = await ctx.db.query(
    'update ship_waits set state = $3, link = $4, read_at = now(), ended_at = case when $5 then now() end where item_id = $1 and target = $2 and ended_at is null returning 1',
    [w.item_id, w.target, over ? stand.ended : stand.open, stand.link ?? null, over],
  );
  if (!over || !mine.length) return false;
  const t = parseShipTarget(w.target)!;
  await tellWaiting(ctx, orgId, w.item_id, { type: 'waited', target: w.target, state: stand.ended, well: stand.well, ...(stand.reason ? { reason: stand.reason } : {}), ...(stand.link ? { link: stand.link } : {}) }, SHIP_ASK, shipWords(t));
  ctx.log.info('ship.wait.ended', { itemId: w.item_id, target: w.target, state: stand.ended, well: stand.well });
  return true;
}

/** Settles each open wait a run read, and wakes the sessions whose wait ended now; answers how many ended. */
export async function settleShips(ctx: AppContext, orgId: string, changes: readonly Changes[]): Promise<number> {
  const read = new Map(changes.flatMap((c) => (c.ships ?? []).map((s) => [`${c.repository}@${s.sha}`, s] as const)));
  if (!read.size) return 0;
  let ended = 0;
  for (const w of await openWaits(ctx.db, orgId)) {
    const ship = read.get(`${w.repository}@${w.sha}`);
    if (ship && (await keep(ctx, orgId, w, shipStand(parseShipTarget(w.target)!.what, ship, w.asked_at, new Date())))) ended++;
  }
  // The session that waited goes on now, not on the next pass (ORC-1021).
  if (ended) await wakePass(ctx, orgId);
  return ended;
}

/** The net: asks for a read of every repository an open wait names, and ends a wait nothing can read; answers how many it ended. */
export async function shipsNet(ctx: AppContext, orgId: string): Promise<number> {
  const waits = await openWaits(ctx.db, orgId);
  let ended = 0;
  for (const repository of new Set(waits.map((w) => w.repository))) {
    const source = await readerOf(ctx, orgId, repository);
    const hub = source !== undefined && source.every_minutes !== null;
    for (const w of waits.filter((x) => x.repository === repository)) {
      const unread = Date.now() - (w.read_at ?? w.asked_at).getTime();
      if (source && unread < (hub ? UNREAD_MS.hub : UNREAD_MS.elsewhere)) continue;
      const reason = source ? `connector ${source.slug} has not been able to read ${repository} for ${hub ? 'an hour' : 'a day'}` : `no git connector that runs reads ${repository} any more`;
      if (await keep(ctx, orgId, w, { ended: 'gone', well: false, reason })) ended++;
    }
    if (hub) await queueConnectorRun(ctx, source, { trigger: 'event', who: 'wait' });
  }
  if (ended) await wakePass(ctx, orgId);
  return ended;
}

/** The organizations with an open wait on a release or a pipeline. */
export const shipOrgs = async (db: Db): Promise<string[]> => (await db.query<{ org_id: string }>(`select distinct s.org_id ${OPEN}`)).map((r) => r.org_id);

/** An open wait, as a card and a next turn say it. */
export interface WaitedShip {
  readonly target: string;
  readonly text: string;
}

/** The releases and pipelines these links wait on that have not ended, each with where it stands. */
export async function shipsWaitedOn(db: Db, itemIds: readonly string[], links: readonly { readonly rel: LinkRel; readonly target: string }[]): Promise<Map<string, WaitedShip[]>> {
  const out = new Map<string, WaitedShip[]>();
  if (!links.some((l) => l.rel === 'waits-on' && parseShipTarget(l.target))) return out;
  const rows = await db.query<{ item_id: string; target: string; state: string | null }>(`select s.item_id, s.target, s.state ${OPEN} and s.item_id = any($1::text[]) order by s.target`, [itemIds]);
  for (const r of rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), { target: r.target, text: `${shipWords(parseShipTarget(r.target)!)} (${r.state ?? 'not read yet'})` }]);
  return out;
}
