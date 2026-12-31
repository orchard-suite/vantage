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
import { movedUnder } from '../tracking/footing-read.ts';
import { STALE } from '../tracking/sql-rules.ts';
import type { Footing } from '../tracking/footing.ts';
import { versionOf } from '../tracking/footing-rules.ts';
import { isOn, liveInstalls } from './install.ts';
import { fireInstall, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';
import type { StaleChange } from './stale-queue.ts';

/** The changes that left a workspace's approved work stale, each with the items it left stale there. */
export async function staleChanges(ctx: AppContext, orgId: string, workspaceId: string): Promise<{ readonly change: StaleChange; readonly keys: readonly string[] }[]> {
  const open = new Set([workspaceId]);
  const rows = await ctx.db.query<{ id: string; key: string; footing: Footing }>(`select i.id, i.key, i.footing from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = $2 and ${STALE} order by i.number`, [orgId, workspaceId]);
  const changes = new Map<string, { readonly change: StaleChange; readonly keys: readonly string[] }>();
  for (const r of rows) {
    const { moved } = await movedUnder(ctx, { id: r.id, orgId, workspaceId, footing: r.footing }, open);
    for (const m of moved) {
      const version = versionOf(m);
      const key = `${m.name}@${version}`;
      const was = changes.get(key);
      const keys = [...(was?.keys ?? []), r.key];
      changes.set(key, { change: { change: m.name, version, items: keys.length }, keys });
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
    for (const c of await staleChanges(ctx, orgId, i.workspaceId)) out.push(await fireInstall(ctx, i, null, { stale: c.change, keys: c.keys }, `stale:${i.id}:${c.change.change}@${c.change.version}`));
  }
  ctx.log.info('jobs.stale.pass', { installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}
