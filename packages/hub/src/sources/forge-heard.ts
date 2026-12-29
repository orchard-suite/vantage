/**
 * A git connector reads a repository when its forge says it was pushed to
 * (Orchard decision 1008, points 3 and 6). The forge's push reaches the
 * event door as a CloudEvent, from the estate's forwarder on its broker or
 * from any app an admin registered; it names the repository and the
 * branch, and it is only a hint: the hub queues a run of each git
 * connector that reads it, and the run reads the repository again before
 * anything is kept. The connector's interval stays as the net. The hub
 * keeps when each repository last heard a push, so a run that finds the
 * head moved with no push heard since the read before reports a missed
 * event. A repository that never heard a push reports nothing.
 */
import type { Changes } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { History } from './history.ts';
import { orgSources } from './repo.ts';
import { queueConnectorRun, runRefusal } from './runs.ts';

/** The forge's event that a repository was pushed to: data `{ repository, branch }`, the repository as host/owner/name. */
export const FORGE_EVENT = 'vantage.forge.pushed';

const named = (repository: string): string => repository.trim().replace(/\.git$/i, '').toLowerCase();

/** Keeps that the forge told of a push to the repository, and has it read (`readPushed`). */
export async function hearPush(ctx: AppContext, orgId: string, repository: string, branch: string | undefined): Promise<{ connectors: number }> {
  const repo = named(repository);
  await ctx.db.query('insert into forge_heard (org_id, repository) values ($1, $2) on conflict (org_id, repository) do update set heard_at = now()', [orgId, repo]);
  return readPushed(ctx, orgId, repository, branch);
}

/**
 * Queues a run of each git connector of the organization that reads the
 * repository, on that branch when both name one; answers how many were
 * queued. A push the hub hears of from the conversation that made it
 * (sprout/hosted-pushed.ts) comes here and is not kept as the forge's word:
 * a forge that tells nothing has missed nothing.
 */
export async function readPushed(ctx: AppContext, orgId: string, repository: string, branch: string | undefined): Promise<{ connectors: number }> {
  const repo = named(repository);
  let connectors = 0;
  for (const s of await orgSources(ctx.db, orgId)) {
    const kind = ctx.connectors.get(s.connector);
    if (!kind?.readsRepository) continue;
    const parsed = kind.configSchema.safeParse(s.config);
    if (!parsed.success || !kind.readsRepository(parsed.data, repository.trim())) continue;
    const reads = kind.readsBranch?.(parsed.data);
    if (branch && reads && reads !== branch) continue;
    const refused = await runRefusal(s, ctx);
    if (refused) {
      ctx.log.info('forge.heard.waits', { connectorId: s.id, repository: repo, reason: refused });
      continue;
    }
    if (await queueConnectorRun(ctx, s, { trigger: 'event', who: 'event' })) connectors++;
  }
  ctx.log.info('forge.heard', { orgId, repository: repo, branch: branch ?? null, connectors });
  return { connectors };
}

/** Whether a run's read of one repository moved its head with no push heard since the read before: the moves no event named. */
export function missedPush(before: Pick<History, 'branch' | 'head' | 'observed'> | undefined, now: Pick<Changes, 'branch' | 'head'>, heardAt: Date | undefined): boolean {
  if (!before || !heardAt || before.branch !== now.branch || before.head === now.head) return false;
  return heardAt.getTime() <= Date.parse(before.observed);
}

/** The repositories of a run whose head moved with no push heard since the read before, as warnings for the run. */
export async function missedPushes(ctx: AppContext, orgId: string, reads: readonly { readonly before: History | undefined; readonly now: Changes }[]): Promise<string[]> {
  const out: string[] = [];
  for (const { before, now } of reads) {
    if (!before || before.head === now.head) continue;
    const heard = await maybe<{ heard_at: Date }>(ctx.db, 'select heard_at from forge_heard where org_id = $1 and repository = $2', [orgId, named(now.repository)]);
    if (!missedPush(before, now, heard?.heard_at)) continue;
    ctx.log.warn('forge.events.missed', { orgId, repository: now.repository, branch: now.branch, from: before.head, to: now.head, lastPush: heard?.heard_at ?? null });
    out.push(`${now.repository} moved on ${now.branch} from ${before.head.slice(0, 8)} to ${now.head.slice(0, 8)} with no push event heard since the read before: the forge's events missed it`);
  }
  return out;
}
