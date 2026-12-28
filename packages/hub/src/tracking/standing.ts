/**
 * Standing delegations (VAN-2010). A scope's steward or a kind's owner
 * gives one agent a scope, with every scope under it, or a kind, and a
 * policy of the acts it may take there alone, until an end date. Like an
 * item (VAN-3006), a delegation is its events: one pure fold turns them
 * into the row, which is written in the same transaction and can be
 * rebuilt from them. Revoking one is an event that ends it at once.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { lineage, scopesUnder } from '../scopes/repo.ts';
import { dayOf } from '../day.ts';
import { toOutbox } from '../events/outbox.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { shared } from '../shared/held.ts';
import { underSql } from './item-facts.ts';

/** The acts VAN-2010 names, which a policy lists. Every other act an agent may only propose. */
export const POLICY_ACTS = ['file', 'split', 'link', 'order', 'dates', 'triage', 'risk', 'status', 'ask', 'delegate', 'close', 'rule'] as const;
export type PolicyAct = (typeof POLICY_ACTS)[number];

/** Each act in the words a refusal and the delegation pages use. */
export const ACT_WORDS: Readonly<Record<PolicyAct, string>> = {
  file: 'file an item',
  split: 'split an item into parts',
  link: 'link items',
  order: 'order items in their list',
  dates: 'set dates',
  triage: 'triage a request or an item in an inbox',
  risk: 'raise or track a risk',
  status: 'write a status update (an edition at status/<scope>, or a note)',
  ask: 'ask a person',
  delegate: 'delegate an item to an agent',
  close: 'close an item with no proof and no change for a stated time',
  rule: "accept, decline, supersede, or deprecate a decision record, where the record's ruling policy lets agents rule (VAN-2016)",
};

/** Where text and links name the delegations, and one by number. */
export const DELEGATIONS = 'delegations';

/** How long an item has had no change before an agent may close it, when the grant names none. */
export const QUIET_DAYS = 30;

/** What a delegation covers: a scope and every scope under it, or a kind. */
export type Over = { readonly scope: string } | { readonly kindId: string };

export interface Standing {
  readonly id: string;
  readonly orgId: string;
  readonly number: number;
  readonly agentId: string;
  /** The person the agent acts for. */
  readonly agentUser: string;
  readonly grantedBy: string;
  readonly over: Over;
  /** The acts it may take alone. */
  readonly policy: readonly PolicyAct[];
  /** The acts it may never take, not even in a proposal; every act in neither list it asks first. */
  readonly never: readonly PolicyAct[];
  readonly quietDays: number;
  /** The last day it is in force, in the estate's time zone. */
  readonly ends: string;
  readonly note: string;
  readonly grantedAt: string;
  readonly revokedAt: string | null;
  readonly revokedBy: string | null;
  readonly position: number;
}

export type StandingData =
  | { readonly type: 'granted'; readonly number: number; readonly agentId: string; readonly agentUser: string; readonly over: Over; readonly policy: readonly PolicyAct[]; readonly never?: readonly PolicyAct[]; readonly quietDays: number; readonly ends: string; readonly note: string }
  /** New terms for one in force: what it may do alone, what never, how long an item is quiet, and its last day. */
  | { readonly type: 'changed'; readonly policy: readonly PolicyAct[]; readonly never: readonly PolicyAct[]; readonly quietDays: number; readonly ends: string }
  | { readonly type: 'revoked'; readonly reason?: string }
  /** The catalog reads its scope under another id (ORC-1029): the same scope, by the id it has now. The hub writes it, never a person. */
  | { readonly type: 'moved'; readonly scope: string };

/** How an act stands under a delegation: taken alone, asked first (proposed), or never. */
export type ActStand = 'alone' | 'ask' | 'never';

/** How each act stands under a delegation's lists. */
export function actStands(s: Pick<Standing, 'policy' | 'never'>): Record<PolicyAct, ActStand> {
  return Object.fromEntries(POLICY_ACTS.map((a) => [a, s.policy.includes(a) ? 'alone' : s.never.includes(a) ? 'never' : 'ask'])) as Record<PolicyAct, ActStand>;
}

/** The lists a choice per act writes: the acts alone, and the acts never; every other act asks first. */
export function listsOf(stands: Partial<Record<PolicyAct, ActStand>>): { policy: PolicyAct[]; never: PolicyAct[] } {
  return { policy: POLICY_ACTS.filter((a) => stands[a] === 'alone'), never: POLICY_ACTS.filter((a) => stands[a] === 'never') };
}

export interface StandingEvent {
  readonly position: number;
  readonly id: string;
  readonly delegationId: string;
  readonly actorId: string | null;
  readonly at: string;
  readonly data: StandingData;
}

/** Folds one event into the delegation before it; `undefined` before the first. */
export function foldStanding(before: Standing | undefined, e: StandingEvent, orgId: string): Standing {
  const d = e.data;
  if (d.type === 'granted') {
    if (before) throw new Error(`delegation ${e.delegationId} is granted twice`);
    return { id: e.delegationId, orgId, number: d.number, agentId: d.agentId, agentUser: d.agentUser, grantedBy: e.actorId ?? '', over: d.over, policy: known(d.policy), never: known(d.never ?? []), quietDays: d.quietDays, ends: d.ends, note: d.note, grantedAt: e.at, revokedAt: null, revokedBy: null, position: e.position };
  }
  if (!before) throw new Error(`event ${e.id} comes before delegation ${e.delegationId} was granted`);
  if (d.type === 'changed') return { ...before, policy: known(d.policy), never: known(d.never), quietDays: d.quietDays, ends: d.ends, position: e.position };
  if (d.type === 'moved') return { ...before, over: { scope: d.scope }, position: e.position };
  return { ...before, revokedAt: before.revokedAt ?? e.at, revokedBy: before.revokedBy ?? e.actorId, position: e.position };
}

/** Whether a delegation holds today: not revoked, and not past its last day. */
export function inForce(s: Pick<Standing, 'revokedAt' | 'ends'>, today = dayOf()): boolean {
  return s.revokedAt === null && s.ends >= today;
}

export function standingState(s: Pick<Standing, 'revokedAt' | 'ends'>, today = dayOf()): 'in force' | 'revoked' | 'ended' {
  return s.revokedAt !== null ? 'revoked' : s.ends < today ? 'ended' : 'in force';
}

interface Row {
  readonly id: string;
  readonly org_id: string;
  readonly number: number;
  readonly agent_id: string;
  readonly agent_user: string;
  readonly granted_by: string;
  readonly scope: string | null;
  readonly kind_id: string | null;
  readonly policy: PolicyAct[];
  readonly never: PolicyAct[] | null;
  readonly quiet_days: number;
  readonly ends: string | Date;
  readonly note: string;
  readonly granted_at: Date;
  readonly revoked_at: Date | null;
  readonly revoked_by: string | null;
  readonly position: string | number;
}

const dateText = (d: string | Date): string => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** The acts of a policy the hub still names: a retired act (the horizon, worked out since VAN-3211) is read as nothing. */
const known = (acts: readonly string[]): PolicyAct[] => acts.filter((a): a is PolicyAct => (POLICY_ACTS as readonly string[]).includes(a));

const fromRow = (r: Row): Standing => ({
  id: r.id,
  orgId: r.org_id,
  number: Number(r.number),
  agentId: r.agent_id,
  agentUser: r.agent_user,
  grantedBy: r.granted_by,
  over: r.scope !== null ? { scope: r.scope } : { kindId: r.kind_id! },
  policy: known(r.policy),
  never: known(r.never ?? []),
  quietDays: Number(r.quiet_days),
  ends: dateText(r.ends),
  note: r.note,
  grantedAt: new Date(r.granted_at).toISOString(),
  revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
  revokedBy: r.revoked_by,
  position: Number(r.position),
});

export async function standingByNumber(db: Db, orgId: string, n: number): Promise<Standing | undefined> {
  const r = await maybe<Row>(db, 'select * from standing_delegations where org_id = $1 and number = $2', [orgId, n]);
  return r ? fromRow(r) : undefined;
}

export async function standingById(db: Db, id: string, lock = false): Promise<Standing | undefined> {
  const r = await maybe<Row>(db, `select * from standing_delegations where id = $1${lock ? ' for update' : ''}`, [id]);
  return r ? fromRow(r) : undefined;
}

/** The delegations a person may read: those they granted, those to their own agents, and every one for an admin; newest first. */
export async function standingsFor(db: Db, orgId: string, userId: string, admin: boolean, limit = 50): Promise<{ rows: Standing[]; total: number }> {
  const where = admin ? 'org_id = $1' : 'org_id = $1 and (granted_by = $2 or agent_user = $2)';
  const params = admin ? [orgId] : [orgId, userId];
  const total = Number((await db.query<{ n: number }>(`select count(*)::int as n from standing_delegations where ${where}`, params))[0]?.n ?? 0);
  const rows = await db.query<Row>(`select * from standing_delegations where ${where} order by number desc limit ${Math.min(Math.max(1, limit), 200)}`, params);
  return { rows: rows.map(fromRow), total };
}

/** Appends one event and writes the row it folds to. Call inside a transaction. */
export async function appendStanding(tx: Db, orgId: string, delegationId: string, before: Standing | undefined, data: StandingData, actor: { readonly userId: string | null; readonly agentId: string | null }): Promise<Standing> {
  const id = ulid();
  const row = (await tx.query<{ position: string | number; at: Date }>('insert into standing_delegation_events (id, org_id, delegation_id, type, actor_id, agent_id, data) values ($1, $2, $3, $4, $5, $6, $7) returning position, at', [id, orgId, delegationId, data.type, actor.userId, actor.agentId, JSON.stringify(data)]))[0]!;
  const after = foldStanding(before, { position: Number(row.position), id, delegationId, actorId: actor.userId, at: new Date(row.at).toISOString(), data }, orgId);
  const v = [after.id, after.orgId, after.number, after.agentId, after.agentUser, after.grantedBy, 'scope' in after.over ? after.over.scope : null, 'kindId' in after.over ? after.over.kindId : null, JSON.stringify(after.policy), after.quietDays, after.ends, after.note, after.grantedAt, after.revokedAt, after.revokedBy, after.position, JSON.stringify(after.never)];
  if (before) await tx.query('update standing_delegations set revoked_at = $2, revoked_by = $3, position = $4, policy = $5, never = $6, quiet_days = $7, ends = $8, scope = $9 where id = $1', [after.id, after.revokedAt, after.revokedBy, after.position, JSON.stringify(after.policy), JSON.stringify(after.never), after.quietDays, after.ends, 'scope' in after.over ? after.over.scope : null]);
  else await tx.query('insert into standing_delegations (id, org_id, number, agent_id, agent_user, granted_by, scope, kind_id, policy, quiet_days, ends, note, granted_at, revoked_at, revoked_by, position, never) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)', v);
  // The estate's broker hears of it once this transaction commits (VAN-6002).
  const subject = `${DELEGATIONS}/${after.number}`;
  await toOutbox(tx, orgId, {
    id,
    type: `vantage.delegation.${data.type}`,
    subject,
    time: new Date(row.at).toISOString(),
    suite: actor.userId === null ? { actor: 'system:hub', authority: 'system:hub', cause: 'catalog', effects: [subject] } : { actor: actor.agentId ? `agent:${actor.agentId}` : `person:${actor.userId}`, authority: `person:${actor.userId}`, cause: 'request', effects: [subject] },
    data: { delegation: after.number, agent: `agent:${after.agentId}`, for: `user:${after.agentUser}`, grantedBy: `user:${after.grantedBy}`, ...after.over, policy: after.policy, never: after.never, ends: after.ends, revoked: after.revokedAt !== null },
  });
  return after;
}

/** A delegation's events folded from the start, beside the row; equal when the row comes from the events. */
export async function rebuildStanding(db: Db, id: string): Promise<{ folded: Standing | undefined; stored: Standing | undefined }> {
  const stored = await standingById(db, id);
  const rows = await db.query<{ position: string; id: string; delegation_id: string; actor_id: string | null; at: Date; data: StandingData }>('select position, id, delegation_id, actor_id, at, data from standing_delegation_events where delegation_id = $1 order by position', [id]);
  const folded = rows.reduce<Standing | undefined>((s, r) => foldStanding(s, { position: Number(r.position), id: r.id, delegationId: r.delegation_id, actorId: r.actor_id, at: new Date(r.at).toISOString(), data: r.data }, stored?.orgId ?? ''), undefined);
  return { folded, stored };
}

/** Where an item stands for a delegation: its kind, and the scope it serves (its own, or its workspace's). */
export interface Reached {
  readonly orgId: string;
  readonly kindId: string;
  readonly scope: string | null;
  readonly workspaceId: string;
}

/**
 * The agent a standing delegation binds on this call: a background run's,
 * under a delegation or a routine (VAN-2020). An agent in a session its
 * person started acts as that person, and no delegation it holds widens or
 * narrows what it may do there.
 */
export function boundAgent(p: Pick<Principal, 'agent' | 'background'>): string | undefined {
  return p.background && p.agent ? p.agent.id : undefined;
}

/**
 * The delegations in force that give this agent the item: over its kind,
 * or over its scope or a scope above it. Oldest first, so the event names
 * the same one each time.
 */
export async function covering(db: Db, agentId: string, at: Reached, today = dayOf()): Promise<Standing[]> {
  const scope = at.scope ?? (await workspaceById(db, at.workspaceId))?.scope ?? null;
  const above = scope ? (await lineage(db, at.orgId, scope)).map((s) => s.id) : [];
  const rows = await db.query<Row>('select * from standing_delegations where org_id = $1 and agent_id = $2 and revoked_at is null and ends >= $3::date and (kind_id = $4 or scope = any($5::text[])) order by number', [at.orgId, agentId, today, at.kindId, above]);
  return rows.map(fromRow);
}

/** Whether any delegation in force gives some agent the item, over its kind or its scope: what lets a background run approve its design (VAN-3135). */
export async function anyCovering(db: Db, at: Reached, today = dayOf()): Promise<boolean> {
  const scope = at.scope ?? (await workspaceById(db, at.workspaceId))?.scope ?? null;
  const above = scope ? (await lineage(db, at.orgId, scope)).map((s) => s.id) : [];
  return (await inForceNow(db, at.orgId, today)).some((d) => d.kind_id === at.kindId || (d.scope !== null && above.includes(d.scope)));
}

/** What each delegation in force is over, held under the organization's `settings` number (VAN-3123 point 4) and read once a day. */
function inForceNow(db: Db, orgId: string, today: string): Promise<{ kind_id: string | null; scope: string | null }[]> {
  return shared(db, orgId, ['settings'], `delegations in force\n${today}`, () => db.query<{ kind_id: string | null; scope: string | null }>('select distinct kind_id, scope from standing_delegations where org_id = $1 and revoked_at is null and ends >= $2::date', [orgId, today]));
}

/** Whether the organization has any delegation in force at all: a list asks once, and covers nothing when it has none. */
export async function anyInForce(db: Db, orgId: string, today = dayOf()): Promise<boolean> {
  return (await inForceNow(db, orgId, today)).length > 0;
}

/** Every scope a delegation in force gives this agent, with every scope under each, from the held tree. */
export async function coveredScopes(db: Db, orgId: string, agentId: string, day: string): Promise<string[]> {
  if (!agentId) return [];
  const rows = await db.query<{ scope: string }>('select distinct scope from standing_delegations where org_id = $1 and agent_id = $2 and revoked_at is null and ends >= $3::date and scope is not null', [orgId, agentId, day]);
  return scopesUnder(db, orgId, rows.map((r) => r.scope));
}

/**
 * The condition a list of items (aliased `i`) adds to hold the items a
 * delegation in force gives this agent: one over the item's kind, or one
 * over a scope its kept facts place it under. `org`, `agent`, `day`, and
 * `scopes` are the parameters that hold the organization, the agent's id,
 * today, and what `coveredScopes` answers.
 */
export function coveredSql(org: number, agent: number, day: number, scopes: number): string {
  return `(exists (select 1 from standing_delegations sd where sd.org_id = $${org} and sd.agent_id = $${agent} and sd.revoked_at is null and sd.ends >= $${day}::date and sd.kind_id = i.kind_id)
    or ${underSql(`$${org}`, `$${scopes}::text[]`)})`;
}

/**
 * For each kind, the agent that starts on an item of it handed to agents
 * (VAN-5043): the oldest delegation in force over the kind, or over its
 * workspace's scope or a scope above it. A kind no delegation covers is not
 * in the map: handing it over would start nobody.
 */
export async function startersOf(db: Db, orgId: string, kinds: readonly { readonly id: string; readonly workspace_id: string }[], today = dayOf()): Promise<Map<string, string>> {
  if (!kinds.length) return new Map();
  const rows = await db.query<{ kind_id: string; agent_id: string | null }>(
    `select k.id as kind_id, (select sd.agent_id from standing_delegations sd where sd.org_id = $1 and sd.revoked_at is null and sd.ends >= $2::date
       and (sd.kind_id = k.id or sd.scope in (with recursive up(id, parent) as (select id, parent from scopes where org_id = $1 and id = w.scope union select s.id, s.parent from scopes s join up u on s.id = u.parent where s.org_id = $1) select id from up))
       order by sd.number limit 1) as agent_id
     from item_kinds k join workspaces w on w.id = k.workspace_id where k.id = any($3::text[])`,
    [orgId, today, kinds.map((k) => k.id)],
  );
  return new Map(rows.flatMap((r) => (r.agent_id ? [[r.kind_id, r.agent_id] as const] : [])));
}
