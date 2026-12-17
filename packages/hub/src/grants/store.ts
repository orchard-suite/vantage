/**
 * Act grants: a person grants their agents one named act once (acts.ts),
 * and the hub lets those agents take it until the person revokes it. Like
 * a delegation (VAN-3006), a grant is its events: one pure fold turns them
 * into the row, written in the same transaction and rebuilt from them.
 * Each time an agent takes the act is an event too, so the grant's
 * history says what was done under it, by which agent, in which run.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { toOutbox } from '../events/outbox.ts';
import { GRANTS, type GrantAct } from './acts.ts';

export interface Grant {
  readonly id: string;
  readonly orgId: string;
  readonly number: number;
  /** The person who granted it; it covers only agents acting for them. */
  readonly userId: string;
  readonly act: GrantAct;
  /** One named agent, or null for every agent acting for the person. */
  readonly agentId: string | null;
  readonly note: string;
  readonly grantedAt: string;
  readonly revokedAt: string | null;
  readonly uses: number;
  readonly usedAt: string | null;
  readonly position: number;
}

/** One act taken under a grant: what it was done to, by which agent, in which run. */
export interface GrantUse {
  readonly what: string;
  readonly agentId: string | null;
  readonly run: string | null;
}

export type GrantData =
  | { readonly type: 'granted'; readonly number: number; readonly act: GrantAct; readonly agentId: string | null; readonly note: string }
  | ({ readonly type: 'used' } & GrantUse)
  | { readonly type: 'revoked' };

export interface GrantEvent {
  readonly position: number;
  readonly id: string;
  readonly grantId: string;
  readonly actorId: string | null;
  readonly at: string;
  readonly data: GrantData;
}

/** Folds one event into the grant before it; `undefined` before the first. */
export function foldGrant(before: Grant | undefined, e: GrantEvent, orgId: string): Grant {
  const d = e.data;
  if (d.type === 'granted') {
    if (before) throw new Error(`grant ${e.grantId} is granted twice`);
    return { id: e.grantId, orgId, number: d.number, userId: e.actorId ?? '', act: d.act, agentId: d.agentId, note: d.note, grantedAt: e.at, revokedAt: null, uses: 0, usedAt: null, position: e.position };
  }
  if (!before) throw new Error(`event ${e.id} comes before grant ${e.grantId} was granted`);
  if (d.type === 'used') return { ...before, uses: before.uses + 1, usedAt: e.at, position: e.position };
  return { ...before, revokedAt: before.revokedAt ?? e.at, position: e.position };
}

interface Row {
  readonly id: string;
  readonly org_id: string;
  readonly number: number;
  readonly user_id: string;
  readonly act: GrantAct;
  readonly agent_id: string | null;
  readonly note: string;
  readonly granted_at: Date;
  readonly revoked_at: Date | null;
  readonly uses: number;
  readonly used_at: Date | null;
  readonly position: string | number;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

const fromRow = (r: Row): Grant => ({ id: r.id, orgId: r.org_id, number: Number(r.number), userId: r.user_id, act: r.act, agentId: r.agent_id, note: r.note, grantedAt: iso(r.granted_at)!, revokedAt: iso(r.revoked_at), uses: Number(r.uses), usedAt: iso(r.used_at), position: Number(r.position) });

export async function grantByNumber(db: Db, orgId: string, n: number, lock = false): Promise<Grant | undefined> {
  const r = await maybe<Row>(db, `select * from act_grants where org_id = $1 and number = $2${lock ? ' for update' : ''}`, [orgId, n]);
  return r ? fromRow(r) : undefined;
}

/** A person's grants, in force first, then newest. */
export async function grantsOf(db: Db, orgId: string, userId: string): Promise<Grant[]> {
  return (await db.query<Row>('select * from act_grants where org_id = $1 and user_id = $2 order by (revoked_at is null) desc, number desc limit 200', [orgId, userId])).map(fromRow);
}

/** The grant in force that lets this agent of the person take the act: one naming the agent first, else one for every agent. */
export async function grantInForce(db: Db, orgId: string, userId: string, act: GrantAct, agentId: string | null): Promise<Grant | undefined> {
  const r = await maybe<Row>(db, 'select * from act_grants where org_id = $1 and user_id = $2 and act = $3 and revoked_at is null and (agent_id is null or agent_id = $4) order by (agent_id is null), number limit 1', [orgId, userId, act, agentId]);
  return r ? fromRow(r) : undefined;
}

/** What was done under a grant, newest first. */
export async function grantUses(db: Db, grantId: string, limit = 20): Promise<(GrantUse & { readonly at: string })[]> {
  const rows = await db.query<{ data: GrantData; at: Date }>("select data, at from act_grant_events where grant_id = $1 and type = 'used' order by position desc limit $2", [grantId, limit]);
  return rows.flatMap((r) => (r.data.type === 'used' ? [{ what: r.data.what, agentId: r.data.agentId, run: r.data.run, at: iso(r.at)! }] : []));
}

/** Appends one event and writes the row it folds to. Call inside a transaction. */
export async function appendGrant(tx: Db, orgId: string, grantId: string, before: Grant | undefined, data: GrantData, actor: { readonly userId: string; readonly agentId: string | null }): Promise<Grant> {
  const id = ulid();
  const row = (await tx.query<{ position: string | number; at: Date }>('insert into act_grant_events (id, org_id, grant_id, type, actor_id, agent_id, data) values ($1, $2, $3, $4, $5, $6, $7) returning position, at', [id, orgId, grantId, data.type, actor.userId, actor.agentId, JSON.stringify(data)]))[0]!;
  const after = foldGrant(before, { position: Number(row.position), id, grantId, actorId: actor.userId, at: new Date(row.at).toISOString(), data }, orgId);
  if (before) await tx.query('update act_grants set revoked_at = $2, uses = $3, used_at = $4, position = $5 where id = $1', [after.id, after.revokedAt, after.uses, after.usedAt, after.position]);
  else await tx.query('insert into act_grants (id, org_id, number, user_id, act, agent_id, note, granted_at, position) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [after.id, orgId, after.number, after.userId, after.act, after.agentId, after.note, after.grantedAt, after.position]);
  // The estate's broker hears of a grant and its end; each use is in the grant's own history.
  if (data.type !== 'used') {
    const subject = `${GRANTS}/${after.number}`;
    await toOutbox(tx, orgId, {
      id,
      type: `vantage.grant.${data.type}`,
      subject,
      time: new Date(row.at).toISOString(),
      suite: { actor: actor.agentId ? `agent:${actor.agentId}` : `person:${actor.userId}`, authority: `person:${actor.userId}`, cause: 'request', effects: [subject] },
      data: { grant: after.number, act: after.act, for: `user:${after.userId}`, agent: after.agentId ? `agent:${after.agentId}` : null, revoked: after.revokedAt !== null },
    });
  }
  return after;
}

/** A grant's events folded from the start, beside the row; equal when the row comes from the events. */
export async function rebuildGrant(db: Db, id: string): Promise<{ folded: Grant | undefined; stored: Grant | undefined }> {
  const r = await maybe<Row>(db, 'select * from act_grants where id = $1', [id]);
  const stored = r ? fromRow(r) : undefined;
  const rows = await db.query<{ position: string; id: string; grant_id: string; actor_id: string | null; at: Date; data: GrantData }>('select position, id, grant_id, actor_id, at, data from act_grant_events where grant_id = $1 order by position', [id]);
  const folded = rows.reduce<Grant | undefined>((g, e) => foldGrant(g, { position: Number(e.position), id: e.id, grantId: e.grant_id, actorId: e.actor_id, at: new Date(e.at).toISOString(), data: e.data }, stored?.orgId ?? ''), undefined);
  return { folded, stored };
}
