/**
 * The recheck net (VAN-0007, VAN-3111). A workspace job on `{on: 'stale'}`
 * fires once for each change that left approved work in its workspace
 * stale: a record, an item above, a box, or a standard, at the version it
 * has now. It never fires once for each item, and never on a clock: a
 * write that can move the ground queues one pass, held back so a burst is
 * one pass, and the pass fires each change it has not fired before. A
 * change it fired keeps its key, so the same version is never handed to
 * a run twice. The run judges only what its workspace holds, the one
 * place its token reaches; work resting on another workspace's ground
 * waits on its owner.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { JOBS_CHANNEL } from '../worker/jobs.ts';
import { movedUnder } from '../tracking/footing-read.ts';
import { STALE } from '../tracking/footing-read.ts';
import type { Footing } from '../tracking/footing.ts';
import { versionOf } from '../tracking/recheck.ts';
import { isOn, liveInstalls } from './install.ts';
import { fireInstall, ITEM_QUIET_MINUTES, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';

/** The key that keeps one pass over an organization's stale work queued at a time. */
export const stalePassKey = (orgId: string): string => `job-stale:${orgId}`;

/** What one change left stale, as a run's trigger names it. */
export interface StaleChange {
  /** The thing that moved, as an item's `#footing` names it. */
  readonly change: string;
  /** Its version now: what the run judges, and what its verdict names. */
  readonly version: string;
  readonly items: number;
}

/**
 * Queues a pass over stale work once the caller's write commits, when an
 * install starts on it. Call it from every write that can move what an
 * approval rests on: an item event, a record, a document, an edition.
 */
export async function queueStalePass(db: Db, orgId: string): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-stale', '{}'::jsonb, now() + make_interval(mins => $4), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = 'stale')
     on conflict do nothing returning id`,
    [randomId(), orgId, stalePassKey(orgId), ITEM_QUIET_MINUTES],
  );
  if (rows.length) await db.notify(JOBS_CHANNEL, rows[0]!.id);
}

/** The read that lists the stale work under a change: by what it rests on, for a record or an item; every stale item otherwise, whose cards name what moved. */
export const staleRead = (change: string): string => (/^[A-Z][A-Z0-9]*-\d+$/.test(change) ? `?rests-on: ${change} is: stale` : '?is: stale');

/** The changes that left a workspace's approved work stale, each with how many items it left stale there. */
export async function staleChanges(ctx: AppContext, orgId: string, workspaceId: string): Promise<StaleChange[]> {
  const open = new Set([workspaceId]);
  const rows = await ctx.db.query<{ id: string; footing: Footing }>(`select i.id, i.footing from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = $2 and ${STALE} order by i.number`, [orgId, workspaceId]);
  const changes = new Map<string, StaleChange>();
  for (const r of rows) {
    const { moved } = await movedUnder(ctx, { id: r.id, orgId, workspaceId, footing: r.footing }, open);
    for (const m of moved) {
      const version = versionOf(m);
      const key = `${m.name}@${version}`;
      const was = changes.get(key);
      changes.set(key, { change: m.name, version, items: (was?.items ?? 0) + 1 });
    }
  }
  return [...changes.values()];
}

/** One pass: each install on stale work fires once for each change it has not fired before. */
export async function stalePass(ctx: AppContext, orgId: string): Promise<Fired[]> {
  if (!jobRunner(ctx.config)) return [];
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => i.trigger.on === 'stale' && isOn(i));
  const out: Fired[] = [];
  for (const i of installs) {
    for (const c of await staleChanges(ctx, orgId, i.workspaceId)) out.push(await fireInstall(ctx, i, null, { stale: c }, `stale:${i.id}:${c.change}@${c.version}`));
  }
  ctx.log.info('jobs.stale.pass', { installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}
