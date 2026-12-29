/**
 * What a conversation on the shared host pushed (VAN-5035). A session on a
 * person's machine reports its own commits through the plugin's hooks; a
 * sandbox runs none, so its host tells each push as an event. The hub
 * keeps the commits as the conversation's run's in the transaction that takes
 * the event, so a hub that restarts loses none, then has the repository
 * read at once: the read links each commit to the item it names, and claims
 * an item nobody holds for the run that made it (tracking/commits.ts).
 */
import type { HostEvent } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { readPushed } from '../sources/forge-heard.ts';
import { keepCommits } from '../tracking/liveness.ts';
import type { Hosted } from './hosted-row.ts';
import { hostedRun, keepHostedRun } from './hosted-run.ts';

export type Pushed = Extract<HostEvent, { kind: 'pushed' }> & { readonly orgId: string };

/** Keeps the push's commits as the conversation's run's, in the transaction that takes its event. */
export async function keepPushed(tx: Db, at: Pick<Hosted, 'id' | 'org_id' | 'user_id'>, e: Extract<HostEvent, { kind: 'pushed' }>): Promise<Pushed> {
  await keepHostedRun(tx, at);
  await keepCommits(tx, { orgId: at.org_id, run: hostedRun(at.id) }, e.commits.map((c) => c.sha), e.commits);
  return { ...e, orgId: at.org_id };
}

/** Has each repository pushed to read, once its commits are kept. One the hub could not queue is read on its connector's own time. */
export async function readAfter(ctx: AppContext, conversationId: string, pushed: readonly Pushed[]): Promise<void> {
  for (const p of pushed) {
    await readPushed(ctx, p.orgId, p.repository, p.branch).then(
      ({ connectors }) => ctx.log.info('sprout.host.pushed', { conversationId, repository: p.repository, branch: p.branch, commits: p.commits.length, connectors }),
      (err: unknown) => ctx.log.warn('sprout.host.pushed.unread', { conversationId, repository: p.repository, error: err as Error }),
    );
  }
}
