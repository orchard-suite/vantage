/**
 * Agents (VAN-2009): an agent is its own principal, acting for one
 * person. Its row names the person, the name it goes by, the client it came
 * through, and the machine or runtime it runs on. A device-flow token and
 * an OAuth grant each name one. Disconnecting it ends its tokens and its
 * grants at once. Its reach is its person's reach, never more.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';

export interface AgentRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly name: string;
  readonly client: string;
  readonly host: string | null;
  readonly created_at: Date;
  readonly revoked_at: Date | null;
  /** When an agent of the company sign-in last called; one with a token or a grant is read from those (`lastUsedSql`). */
  readonly last_used_at?: Date | null;
}

/** An agent as the person sees it: with when it last called the hub. */
export interface AgentListed extends AgentRow {
  readonly last_used_at: Date | null;
}

export interface NewAgent {
  readonly orgId: string;
  readonly userId: string;
  readonly name: string;
  readonly client: string;
  readonly host?: string | null | undefined;
}

/** When agent `a` last called the hub, however it signs in: by a token, by a grant, or through the company sign-in. */
export const lastUsedSql = (a: string): string =>
  `greatest(${a}.last_used_at, (select max(t.last_used_at) from tokens t where t.agent_id = ${a}.id), (select max(g.last_used_at) from oauth_grants g where g.agent_id = ${a}.id))`;

/** What the hub calls an agent whose sign-in named its application by id alone, until its template's catalog entry names it (catalog/agent-names.ts). */
export const unnamed = (client: string): string => `an app (${client})`;

const clean = (s: string, max: number): string => s.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

export async function createAgent(db: Db, a: NewAgent): Promise<AgentRow> {
  const id = `agt_${randomId(12)}`;
  const host = a.host ? clean(a.host, 120) : '';
  await db.query('insert into agents (id, org_id, user_id, name, client, host) values ($1, $2, $3, $4, $5, $6)', [id, a.orgId, a.userId, clean(a.name, 120) || 'an agent', clean(a.client, 200) || 'unknown', host || null]);
  return (await agentById(db, id))!;
}

const FOR_CLIENT = 'select * from agents where org_id = $1 and user_id = $2 and client = $3 and revoked_at is null order by created_at, id limit 1';
/** How often a call through the company sign-in is written down, in milliseconds. */
const CALLED_EVERY = 60_000;

/**
 * The agent an outside app is for a person, when it brings the person's own
 * token from the sign-in provider: one row per person and client, made the
 * first time it calls. A disconnected row is never used again; the next call
 * through that client makes a new one, because only the sign-in provider ends
 * an app's reach for a person. Two first calls at once make one row: the
 * second waits for the first and finds it. Its last call is kept to the
 * minute, as a token's is.
 */
export async function agentForClient(db: Db, a: NewAgent): Promise<AgentRow> {
  const client = clean(a.client, 200);
  const found = await maybe<AgentRow>(db, FOR_CLIENT, [a.orgId, a.userId, client]);
  const agent =
    found ??
    (await db.transaction(async (tx) => {
      await tx.query("select pg_advisory_xact_lock(hashtext('vantage.agents.' || $1), hashtext($2))", [a.userId, client]);
      return (await maybe<AgentRow>(tx, FOR_CLIENT, [a.orgId, a.userId, client])) ?? createAgent(tx, { ...a, client });
    }));
  if (!agent.last_used_at || Date.now() - new Date(agent.last_used_at).getTime() > CALLED_EVERY) await db.query('update agents set last_used_at = now() where id = $1', [agent.id]);
  return agent;
}

/**
 * The agent a person's own token is once an agent signs in at /mcp with it
 * (a plugin given a token made by hand): one per token, made the first time
 * and kept on the token, so every later call with it is that agent's, as a
 * grant's are, and its session's key is kept (VAN-3167).
 */
export async function agentForToken(db: Db, orgId: string, userId: string, tokenId: string): Promise<AgentRow> {
  const t = await maybe<{ name: string; agent_id: string | null }>(db, 'select name, agent_id from tokens where id = $1 and user_id = $2', [tokenId, userId]);
  const held = t?.agent_id ? await agentById(db, t.agent_id) : undefined;
  if (held) return held;
  const agent = await agentForClient(db, { orgId, userId, name: t?.name ?? 'an agent', client: `token:${tokenId}` });
  await db.query('update tokens set agent_id = $2 where id = $1 and agent_id is null', [tokenId, agent.id]);
  return agent;
}

export async function agentById(db: Db, id: string): Promise<AgentRow | undefined> {
  return maybe<AgentRow>(db, 'select * from agents where id = $1', [id]);
}

/** How an agent reads to people: its name, and the machine it runs on. */
export function agentLabel(a: Pick<AgentRow, 'name' | 'host'>): string {
  return a.host && !a.name.endsWith(` on ${a.host}`) ? `${a.name} on ${a.host}` : a.name;
}

/** The agents acting for a person that are not disconnected, newest first. */
export async function listAgents(db: Db, userId: string): Promise<AgentListed[]> {
  return db.query<AgentListed>(
    `select a.*, ${lastUsedSql('a')} as last_used_at
       from agents a where a.user_id = $1 and a.revoked_at is null order by a.created_at desc`,
    [userId],
  );
}

/** Disconnects an agent: its tokens and its grants end now. `userId` null is an admin. */
export async function revokeAgent(db: Db, orgId: string, id: string, userId: string | null): Promise<boolean> {
  return db.transaction(async (tx) => {
    const rows = userId === null
      ? await tx.query('update agents set revoked_at = now() where org_id = $1 and id = $2 and revoked_at is null returning id', [orgId, id])
      : await tx.query('update agents set revoked_at = now() where org_id = $1 and id = $2 and user_id = $3 and revoked_at is null returning id', [orgId, id, userId]);
    if (!rows.length) return false;
    await tx.query('update oauth_grants set revoked_at = now() where agent_id = $1 and revoked_at is null', [id]);
    await tx.query('update tokens set revoked_at = now() where agent_id = $1 and revoked_at is null', [id]);
    return true;
  });
}

/** Keeps an agent its person looked at: the Agents page offers to remove it no more. */
export async function keepAgent(db: Db, orgId: string, id: string, userId: string): Promise<boolean> {
  return (await db.query('update agents set kept_at = now() where org_id = $1 and id = $2 and user_id = $3 and revoked_at is null returning id', [orgId, id, userId])).length > 0;
}

/** Gives an agent a name people read; its person or an admin (`userId` null). The name it was made with is gone. */
export async function renameAgent(db: Db, orgId: string, id: string, name: string, userId: string | null): Promise<AgentRow | undefined> {
  const clear = clean(name, 120);
  if (!clear) return undefined;
  const rows = userId === null
    ? await db.query<{ id: string }>('update agents set name = $3 where org_id = $1 and id = $2 and revoked_at is null returning id', [orgId, id, clear])
    : await db.query<{ id: string }>('update agents set name = $3 where org_id = $1 and id = $2 and user_id = $4 and revoked_at is null returning id', [orgId, id, clear, userId]);
  return rows.length ? agentById(db, id) : undefined;
}

/** Each agent's label by id, for history and cards. */
export async function agentLabels(db: Db, ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = await db.query<{ id: string; name: string; host: string | null }>('select id, name, host from agents where id = any($1::text[])', [want]);
  return new Map(rows.map((r) => [r.id, agentLabel(r)]));
}
