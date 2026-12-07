/**
 * The close-shipped net (VAN-3129). A workspace job on `{on: 'released'}`
 * fires when work in its workspace ships and nobody closed it: under way,
 * nobody at it, and a release carries every commit that names it, with
 * lines of its Done when still open, or none (an orphan). It never fires on
 * a clock and never once for each item: an item write queues one pass,
 * held a short spell so a burst is one pass, and the pass fires once with
 * every item it has not handed the install before, at the release it has
 * now and as an orphan or not. So an item comes again only with a new
 * release, or when it becomes an orphan; what the run itself ticks never
 * fires it again.
 */
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import { factWhere } from '../tracking/facts.ts';
import { isOn, liveInstalls, type Install } from './install.ts';
import { fireInstall, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';
import type { Shipped } from './released-queue.ts';

/** The most items one fire hands a run; the rest come with the next pass. */
export const RELEASED_MAX = 50;

/** The release a link names, as `host/owner/name@tag`, and when it was cut. */
const RELEASE = "(regexp_match(l.target, '^release:([^@]+@[^@]+)@'))[1]";
const RELEASED_AT = "(regexp_match(l.target, '^release:[^@]+@[^@]+@([^@]+)@'))[1]::timestamptz";

/** The released items in an install's workspace it has not been handed as they stand now, oldest first. */
export async function shippedNow(ctx: AppContext, i: Install): Promise<Shipped[]> {
  return ctx.db.query<Shipped>(
    `select i.key, r.release, o.orphan from items i join item_kinds k on k.id = i.kind_id
      cross join lateral (select ${RELEASE} as release from item_links l where l.item_id = i.id and l.rel = 'proof' and l.target like 'release:%' order by ${RELEASED_AT} desc limit 1) r
      cross join lateral (select ${factWhere('orphan')} as orphan) o
      where i.org_id = $1 and i.workspace_id = $2 and ${factWhere('released')}
        and not exists (select 1 from job_fires f where f.install_id = $3 and f.cause -> 'released' -> 'items' @> jsonb_build_array(jsonb_build_object('key', i.key, 'release', r.release, 'orphan', o.orphan)))
      order by i.number limit ${RELEASED_MAX}`,
    [i.orgId, i.workspaceId, i.id],
  );
}

/** One pass: each install on released work fires once with every item it has not been handed. */
export async function releasedPass(ctx: AppContext, orgId: string): Promise<Fired[]> {
  if (!jobRunner(ctx.config)) return [];
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => i.trigger.on === 'released' && isOn(i));
  const out: Fired[] = [];
  for (const i of installs) {
    const items = await shippedNow(ctx, i);
    if (!items.length) continue;
    const digest = createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16);
    out.push(await fireInstall(ctx, i, null, { released: { items } }, `released:${i.id}:${digest}`));
  }
  ctx.log.info('jobs.released.pass', { installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}
