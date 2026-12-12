/**
 * Fresh numbers come first (VAN-3161): when a round of a checkpoint opens
 * for a person, each source their goals are measured from is read again.
 * A connector the hub may run is queued a run, and the end of that run
 * measures its goals. One that runs on a machine of its own is measured
 * from what it last sent.
 */
import type { AppContext } from '../context.ts';
import { connectorIn } from '../sources/repo.ts';
import { queueConnectorRun, runRefusal } from '../sources/runs.ts';
import { parseReads } from './goal.ts';
import { measureFromSource } from './measure.ts';
import type { LabelValue } from './state.ts';

/** A goal as a refresh reads it: where it is kept, and what its labels say of its measure. */
export interface Measured {
  readonly id: string;
  readonly workspaceId: string;
  readonly labels: Readonly<Record<string, LabelValue>>;
}

/** The connector a goal's number is read from, when a source keeps it. */
function connectorOf(g: Measured): string | undefined {
  const reads = g.labels['reads'];
  if (g.labels['measure'] !== 'source' || typeof reads !== 'string') return undefined;
  try {
    return parseReads(reads).connector;
  } catch {
    return undefined;
  }
}

/** Reads again every source a person's goals are measured from. Answers how many runs it queued and the goals it measured. */
export async function refreshSources(ctx: AppContext, goals: readonly Measured[]): Promise<{ readonly queued: number; readonly measured: readonly string[] }> {
  const sources = new Map<string, { workspaceId: string; slug: string; ids: string[] }>();
  for (const g of goals) {
    const slug = connectorOf(g);
    if (!slug) continue;
    const at = sources.get(`${g.workspaceId} ${slug}`) ?? { workspaceId: g.workspaceId, slug, ids: [] };
    at.ids.push(g.id);
    sources.set(`${g.workspaceId} ${slug}`, at);
  }
  let queued = 0;
  const measured: string[] = [];
  for (const { workspaceId, slug, ids } of sources.values()) {
    const s = await connectorIn(ctx.db, workspaceId, slug);
    if (!s) continue;
    if (!(await runRefusal(s, ctx)) && (await queueConnectorRun(ctx, s, { trigger: 'event', who: 'checkpoint' }))?.queued) queued += 1;
    measured.push(...(await measureFromSource(ctx, s, ids)));
  }
  return { queued, measured };
}
