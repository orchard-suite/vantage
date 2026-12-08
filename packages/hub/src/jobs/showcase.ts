/**
 * The showcase net (VAN-3143). A workspace job on `{on: 'showcase'}` fires
 * once for each done item in its workspace that is owed its page, once
 * the work under it has been at rest for a spell: one run, one item, one
 * page. It never fires on a clock. An item write queues one pass; the pass
 * fires what is at rest and comes back for what is not. The run's own
 * writes never fire it again, because its verdict ends what the item is
 * owed; a finished piece or a new release under the item moves its
 * version, and the item is owed a new edition. A run that ends with no
 * verdict is fired once more, and never a third time at the same version:
 * its ended run tells the workspace's admins.
 */
import type { AppContext } from '../context.ts';
import { SHOWCASE_DUE, SHOWCASE_QUIET_MINUTES, SHOWCASE_REST, SHOWCASE_VERSION } from '../tracking/showcase-rules.ts';
import { isOn, liveInstalls, type Install } from './install.ts';
import { fireInstall, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';
import { queueShowcasePass } from './showcase-queue.ts';

/** The most items one pass reads for an install; the rest come with the next pass. */
export const SHOWCASE_MAX = 50;
/** How many times an item is fired at one version: once, and once more when that run gave no verdict. */
export const SHOWCASE_TRIES = 2;
/** How long a fired run has to give its verdict before the item is fired again. */
export const SHOWCASE_RETRY_MINUTES = 60;

interface DueRow {
  readonly key: string;
  readonly version: string;
  readonly rest: Date;
}

/** The done items in an install's workspace owed a showcase now, the longest at rest first. */
export async function owedNow(ctx: AppContext, i: Install): Promise<DueRow[]> {
  return ctx.db.query<DueRow>(
    `select i.key, ${SHOWCASE_VERSION} as version, ${SHOWCASE_REST} as rest from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.workspace_id = $2 and ${SHOWCASE_DUE} order by rest limit ${SHOWCASE_MAX}`,
    [i.orgId, i.workspaceId],
  );
}

/** One pass: each install on finished work fires once for each item owed its page and at rest, and the pass comes back for what is not yet. */
export async function showcasePass(ctx: AppContext, orgId: string, now = new Date()): Promise<Fired[]> {
  if (!jobRunner(ctx.config)) return [];
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => i.trigger.on === 'showcase' && isOn(i));
  const out: Fired[] = [];
  let next: number | undefined;
  const later = (at: number): void => {
    next = next === undefined ? at : Math.min(next, at);
  };
  let missed = 0;
  for (const i of installs) {
    for (const d of await owedNow(ctx, i)) {
      const rested = new Date(d.rest).getTime() + SHOWCASE_QUIET_MINUTES * 60_000;
      if (rested > now.getTime()) {
        later(rested);
        continue;
      }
      const prefix = `showcase:${i.id}:${d.key}:${d.version}:`;
      // A fire a budget held back was never sent: it is no try, and it goes so the item can fire under its key again.
      await ctx.db.query('delete from job_fires where install_id = $1 and key like $2 and held is not null and sent_at is null', [i.id, `${prefix}%`]);
      const fired = await ctx.db.query<{ at: Date; told_at: Date | null }>('select at, told_at from job_fires where install_id = $1 and key like $2 order by at', [i.id, `${prefix}%`]);
      if (fired.length >= SHOWCASE_TRIES) {
        missed += 1;
        continue;
      }
      const last = fired.at(-1);
      // The run it fired has its time to give a verdict: until it ends, or its time is up.
      const retry = last ? new Date(last.at).getTime() + SHOWCASE_RETRY_MINUTES * 60_000 : 0;
      if (last && !last.told_at && retry > now.getTime()) {
        later(retry);
        continue;
      }
      out.push(await fireInstall(ctx, i, null, { showcase: { item: d.key, version: d.version } }, `${prefix}${fired.length + 1}`, now));
      // The pass looks again once the run's time is up, so a run with no verdict, or a fire a budget held, is taken up with no other write.
      later(now.getTime() + SHOWCASE_RETRY_MINUTES * 60_000);
    }
  }
  if (next !== undefined) await queueShowcasePass(ctx.db, orgId, new Date(next));
  if (missed) ctx.log.warn('jobs.showcase.missed', { items: missed, tries: SHOWCASE_TRIES });
  ctx.log.info('jobs.showcase.pass', { installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length, next: next === undefined ? null : new Date(next).toISOString() });
  return out;
}
