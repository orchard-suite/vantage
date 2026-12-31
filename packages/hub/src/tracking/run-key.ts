/**
 * A session's run key (VAN-3167). A plugin that reaches the hub over HTTP
 * signs its person in through the hub, and its hooks hold no token. So the
 * session makes a random key, sends it once over its signed-in connection,
 * and the hub keeps the key's hash on the run. A call that names the run
 * and carries its key as its bearer speaks as that run's agent for its
 * person, on the session routes alone: it beats, says its turn, names the
 * run, reports its spend, asks what is left of its order, and ends it.
 * The key opens nothing else.
 *
 * The key also ties a connection to its session. A connection may start
 * before its session's first hook has said which run it is, so it sends
 * the key alone and the hub keeps the hash under the connection's own
 * name. The session's first report names its run and speaks with the same
 * key, and the key moves to that run. A call that sends the key and names
 * no run is then that run's.
 */
import { createHash } from 'node:crypto';
import { RUN_HEADER, RUN_KEY_BEARER, RUN_KEY_HEADER } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { Db } from '../db/db.ts';
import { backgroundOf, CONNECTION_RUN, type Principal } from '../auth/principal.ts';
import { agentLabel } from '../auth/agents.ts';
import type { Ai } from '../auth/agent-shown.ts';
import { memberTeams } from '../auth/identity.ts';
import { carriedNumbers, numbersColumn } from '../shared/held.ts';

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
export async function registerRunKey(ctx: AppContext, p: Principal, key: string, ai?: Ai): Promise<void> {
  // A key that is not kept leaves every report its session makes refused, so the reason is logged.
  if (!p.agent || !p.run) {
    ctx.log.info('run.key.dropped', { reason: p.agent ? 'no run' : 'the connection signed in as no agent', userId: p.userId, via: p.via, client: p.client ?? null });
    return;
  }
  const kept = await ctx.db.query<{ id: string }>(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, key_hash, background, ai) values ($1, $2, $3, $4, now(), now(), 0, $5, $6, $7)
       on conflict (org_id, id) do update set key_hash = excluded.key_hash, agent_id = coalesce(runs.agent_id, excluded.agent_id), background = coalesce(runs.background, excluded.background), ai = coalesce(excluded.ai, runs.ai)
       where runs.user_id is not distinct from excluded.user_id and runs.key_hash is distinct from excluded.key_hash returning id`,
    [p.orgId, p.run, p.userId, p.agent.id, hashOf(key), backgroundOf(p), ai ?? null],
  );
  if (kept.length) ctx.log.info('run.key', { run: p.run, agentId: p.agent.id });
  else ctx.log.info('run.key.held', { run: p.run, agentId: p.agent.id, reason: 'the run holds this key already, or another person holds the run' });
}

/**
 * Keeps which AI a connection's run is, for one that sent no key. A run
 * already made takes it, and one with no act yet starts its row here.
 */
export async function sayRunAi(db: Db, p: Principal, ai: Ai): Promise<void> {
  if (!p.agent || !p.run) return;
  await db.query(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, background, ai) values ($1, $2, $3, $4, now(), now(), 0, $5, $6)
       on conflict (org_id, id) do update set ai = excluded.ai where runs.user_id is not distinct from excluded.user_id and runs.ai is distinct from excluded.ai`,
    [p.orgId, p.run, p.userId, p.agent.id, backgroundOf(p), ai],
  );
}

/**
 * The run a signed-in call is part of when it names none and sends a
 * session's key: the run that key was moved to, for the same person. None
 * while the key still sits under a connection's own name.
 */
export async function keyedRun(db: Db, req: Request, orgId: string, userId: string): Promise<string | undefined> {
  if (req.headers.get(RUN_HEADER)?.trim()) return undefined;
  const key = runKeyOf(req);
  if (!key) return undefined;
  const row = await maybe<{ id: string }>(db, `select id from runs where key_hash = $1 and org_id = $2 and user_id = $3 and id not like '${CONNECTION_RUN}%' limit 1`, [hashOf(key), orgId, userId]);
  return row?.id;
}

/**
 * Moves a key from the connection that sent it with no run to the run its
 * session names, for the connection's own person and agent. The
 * connection's row goes when it wrote nothing. A run another person holds
 * is left as it is, and so is the key. The connection the key moved from,
 * when it moved.
 */
async function adoptRunKey(db: Db, key: string, run: string, as?: { readonly orgId: string; readonly userId: string }): Promise<string | undefined> {
  const hash = hashOf(key);
  return db.transaction(async (tx) => {
    const held = await maybe<{ org_id: string; id: string; user_id: string; agent_id: string; background: string | null; ai: string | null; events: number }>(
      tx,
      `select org_id, id, user_id, agent_id, background, ai, events from runs where key_hash = $1 and id like '${CONNECTION_RUN}%' and user_id is not null and agent_id is not null${as ? ' and org_id = $2 and user_id = $3' : ''} limit 1 for update`,
      as ? [hash, as.orgId, as.userId] : [hash],
    );
    if (!held) return undefined;
    const moved = await tx.query<{ id: string }>(
      `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, key_hash, background, ai) values ($1, $2, $3, $4, now(), now(), 0, $5, $6, $7)
         on conflict (org_id, id) do update set key_hash = excluded.key_hash, agent_id = coalesce(runs.agent_id, excluded.agent_id), background = coalesce(runs.background, excluded.background), ai = coalesce(runs.ai, excluded.ai)
         where runs.user_id is not distinct from excluded.user_id returning id`,
      [held.org_id, run, held.user_id, held.agent_id, hash, held.background, held.ai],
    );
    if (!moved.length) return undefined;
    await tx.query('delete from runs where org_id = $1 and id = $2 and events = 0', [held.org_id, held.id]);
    await tx.query('update runs set key_hash = null where org_id = $1 and id = $2', [held.org_id, held.id]);
    return held.id;
  });
}

/**
 * A signed-in session's report carries its key: the hub keeps it on the
 * run the report names, moving it there from the session's connection when
 * that connection started first.
 */
export async function tieRunKey(ctx: AppContext, p: Principal, key: string): Promise<void> {
  if (!p.agent || !p.run) return;
  if (await maybe(ctx.db, 'select 1 from runs where org_id = $1 and id = $2 and key_hash = $3', [p.orgId, p.run, hashOf(key)])) return;
  const from = await adoptRunKey(ctx.db, key, p.run, { orgId: p.orgId, userId: p.userId });
  if (from) ctx.log.info('run.key.moved', { run: p.run, connection: from, agentId: p.agent.id });
  else await registerRunKey(ctx, p, key);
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
  // The run, its agent, and its person, in one statement (VANW-6389): every report a session's hooks send signs in this way.
  const kept = () =>
    maybe<{ org_id: string; user_id: string | null; agent_id: string | null; agent_name: string | null; agent_host: string | null; agent_revoked: Date | null; person_org: string | null; subject: string | null; disabled_at: Date | null; shared_numbers: Record<string, number | string> | null }>(
      ctx.db,
      `select r.org_id, r.user_id, r.agent_id, a.name as agent_name, a.host as agent_host, a.revoked_at as agent_revoked, u.org_id as person_org, u.subject, u.disabled_at, ${numbersColumn('u.org_id')}
         from runs r left join agents a on a.id = r.agent_id left join users u on u.id = r.user_id where r.key_hash = $1 and r.id = $2`,
      [hashOf(key), run],
    );
  // A key its connection sent before the session named its run moves to the run this first report names.
  let row = await kept();
  if (!row) {
    const from = await adoptRunKey(ctx.db, key, run);
    if (from) ctx.log.info('run.key.moved', { run, connection: from });
    else ctx.log.info('run.key.unmatched', { run, reason: 'neither this run nor a connection holds the key' });
    row = from ? await kept() : undefined;
  }
  if (!row?.user_id || !row.agent_id || !row.agent_name || row.agent_revoked) return undefined;
  if (!row.subject || row.disabled_at || row.person_org !== row.org_id) return undefined;
  if (row.shared_numbers) await carriedNumbers(ctx.db, row.org_id, row.shared_numbers);
  const person = { userId: row.user_id, orgId: row.org_id, subject: row.subject, teamIds: await memberTeams(ctx.db, row.user_id, row.org_id) };
  const agent = { id: row.agent_id, label: agentLabel({ name: row.agent_name, host: row.agent_host }) };
  // The person's own reach and no role above it: a key never carries an admin's or a reader's sight.
  return { ...person, surface: 'api', via: 'token', agent, run };
}

/**
 * Marks the session's run as one its instructions reached: the run the
 * key speaks on, else the run a person's own sign-in names in its header.
 * Only the caller's own run is marked; one the hub has not seen yet is
 * kept now, for its first report to join. Answers the run, or undefined
 * when the caller named none.
 */
export async function markStacked(ctx: AppContext, p: Principal, req: Request): Promise<string | undefined> {
  const run = p.run ?? req.headers.get(RUN_HEADER)?.trim();
  if (!run || !RUN.test(run)) return undefined;
  await ctx.db.query(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, stacked) values ($1, $2, $3, $4, now(), now(), 0, true)
       on conflict (org_id, id) do update set stacked = true where runs.user_id is not distinct from excluded.user_id`,
    [p.orgId, run, p.userId, p.agent?.id ?? null],
  );
  return run;
}
