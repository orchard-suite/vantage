/**
 * A session's run key (VAN-3167). A plugin that reaches the hub over HTTP
 * signs its person in through the hub, and its hooks hold no token. So the
 * session makes a random key, sends it once over its signed-in connection,
 * and the hub keeps the key's hash on the run. A call that names the run
 * and carries its key as its bearer speaks as that run's agent for its
 * person, on the session routes alone: it beats, says its turn, names the
 * run, reports its spend, asks what is left of its hand-out, and ends it.
 * The key opens nothing else.
 */
import { createHash } from 'node:crypto';
import { RUN_HEADER, RUN_KEY_BEARER, RUN_KEY_HEADER } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { backgroundOf, type Principal } from '../auth/principal.ts';
import { agentById, agentLabel } from '../auth/agents.ts';
import { personPrincipal } from '../models/desk.ts';

/** A key as a session makes it: long, random, and plain enough for a header and a shell. */
const KEY = /^[A-Za-z0-9_-]{32,128}$/;
const RUN = /^[\w.:-]{1,100}$/;

/** The run key a signed-in connection sends to be kept, or none when it sends none or one no session would make. */
export function runKeyOf(req: Request): string | undefined {
  const raw = req.headers.get(RUN_KEY_HEADER)?.trim();
  return raw && KEY.test(raw) ? raw : undefined;
}

/** The run key a call speaks with: its bearer, which every front door lets through to the hub, else the key's own header. */
function spokenKey(req: Request): string | undefined {
  const auth = req.headers.get('authorization')?.trim();
  const bearer = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : undefined;
  const raw = bearer?.startsWith(RUN_KEY_BEARER) ? bearer.slice(RUN_KEY_BEARER.length) : undefined;
  return raw && KEY.test(raw) ? raw : runKeyOf(req);
}

const hashOf = (key: string): string => createHash('sha256').update(key).digest('hex');

/**
 * Keeps the key a session sent with its run, for the person and agent its
 * connection signed in as. A session started again sends a new key, and the
 * newest holds. A run another person holds is left as it is. The row it
 * makes does not beat: a session whose loop never starts keeps the timer.
 */
export async function registerRunKey(ctx: AppContext, p: Principal, key: string): Promise<void> {
  if (!p.agent || !p.run) return;
  const kept = await ctx.db.query<{ id: string }>(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, key_hash, background) values ($1, $2, $3, $4, now(), now(), 0, $5, $6)
       on conflict (org_id, id) do update set key_hash = excluded.key_hash, agent_id = coalesce(runs.agent_id, excluded.agent_id), background = coalesce(runs.background, excluded.background)
       where runs.user_id is not distinct from excluded.user_id and runs.key_hash is distinct from excluded.key_hash returning id`,
    [p.orgId, p.run, p.userId, p.agent.id, hashOf(key), backgroundOf(p)],
  );
  if (kept.length) ctx.log.info('run.key', { run: p.run, agentId: p.agent.id });
}

/**
 * Who a run key speaks as: the run's agent, for the run's person, on that
 * run. Undefined when the request carries no run and key the hub keeps, or
 * the person or the agent is gone.
 */
export async function runKeyPrincipal(ctx: AppContext, req: Request): Promise<Principal | undefined> {
  const key = spokenKey(req);
  const run = req.headers.get(RUN_HEADER)?.trim();
  if (!key || !run || !RUN.test(run)) return undefined;
  const row = await maybe<{ org_id: string; user_id: string | null; agent_id: string | null }>(ctx.db, 'select org_id, user_id, agent_id from runs where key_hash = $1 and id = $2', [hashOf(key), run]);
  if (!row?.user_id || !row.agent_id) return undefined;
  const agent = await agentById(ctx.db, row.agent_id);
  if (!agent || agent.revoked_at) return undefined;
  const person = await personPrincipal(ctx.db, row.user_id);
  if (!person || person.orgId !== row.org_id) return undefined;
  // The person's own reach and no role above it: a key never carries an admin's or a reader's sight.
  return { userId: person.userId, orgId: person.orgId, subject: person.subject, teamIds: person.teamIds, surface: 'api', via: 'token', agent: { id: agent.id, label: agentLabel(agent) }, run };
}
