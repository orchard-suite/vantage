/**
 * The run a conversation on the shared host is (VAN-5035, VAN-5085). A
 * session on a person's machine beats, and its beats make and keep its run.
 * A sandbox runs no plugin, so nothing there beats: the hub hears the
 * conversation itself, and keeps its run from that. The run lives while the
 * conversation is open there; its claim is held while a turn runs, or, for
 * an item's builder, until it rests (tracking/rest.ts).
 */
import type { Db } from '../db/db.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { aiSql } from '../auth/agent-shown.ts';
import { SPROUT_AGENT } from './agent.ts';
import { HOST_AWAY_MS, SHARED_HOST } from './hosts.ts';
import { servedBy } from '../proving/org.ts';

/** The run a conversation on the shared host is, as the runtime names it on every call it makes. */
export const hostedRun = (conversationId: string): string => `${HOSTED_RUN}${conversationId}`;

/** Makes the conversation's run, or says it is at work again. */
export async function keepHostedRun(db: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }): Promise<void> {
  await db.query(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, ai) select $1, $2, $3, $4, c.created_at, now(), 0, ${aiSql('coalesce(c.ran, c.model)')} from sprout_conversation_rows c where c.id = $5
       on conflict (org_id, id) do update set agent_id = coalesce(runs.agent_id, excluded.agent_id), last_at = greatest(runs.last_at, excluded.last_at), ai = coalesce(excluded.ai, runs.ai), ended = null, ended_at = null`,
    [at.org_id, hostedRun(at.id), at.user_id, SPROUT_AGENT.id, at.id],
  );
}

/** SQL: a turn of the conversation this run (the SQL `run`, in the organization `org`) is runs on the shared host now. */
export const hostedTurnRuns = (org: string, run: string): string =>
  `exists (select 1 from sprout_conversations tc join sprout_hosted th on th.conversation_id = tc.id where tc.org_id = ${org} and '${HOSTED_RUN}' || tc.id = ${run} and tc.host = '${SHARED_HOST}' and th.turn is not null)`;

/**
 * Renews the claims conversations on the shared host hold, as a beat renews
 * a session's: each whose turn runs, and each of an item's builder that has
 * not rested, while the hub hears from the shared host. Answers how many.
 */
export async function beatHosted(db: Db, minutes: number): Promise<number> {
  const rows = await db.query(
    `update item_rows i set claim_until = now() + make_interval(mins => $1)
       from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id
      where i.claim_run like '${HOSTED_RUN}%' and c.id = substr(i.claim_run, ${HOSTED_RUN.length + 1}) and c.org_id = i.org_id and c.user_id = i.claim_user
        and c.host = '${SHARED_HOST}' and h.state = 'open' and (h.turn is not null or c.works = 'start')
        and i.discarded is null and i.claim_until < now() + make_interval(mins => $1) / 2
        and exists (select 1 from sprout_shared_hosts g where ${servedBy('c.org_id', 'g.org_id')} and g.seen_at >= now() - make_interval(secs => ${HOST_AWAY_MS / 1000}))
      returning i.id`,
    [minutes],
  );
  return rows.length;
}
