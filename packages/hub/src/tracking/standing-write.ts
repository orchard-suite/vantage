/**
 * Granting and revoking standing delegations (VAN-2010). A scope's steward
 * grants one over that scope, and a kind's owner (a person who writes the
 * workspace that holds the kind) one over the kind, to one agent. A
 * person grants; an agent never does. The grantor, the steward or owner
 * of what it covers, the agent's person, or an admin revokes one, and it
 * ends at once. Each is one event, in one transaction.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { agentLabel } from '../auth/agents.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { ulid } from '../decisions/ulid.ts';
import { dayOf } from '../day.ts';
import { actsFor } from '../standards/steward.ts';
import { checkScope } from './owner.ts';
import { kindById, kindByPrefix } from './kinds.ts';
import { appendStanding, DELEGATIONS, POLICY_ACTS, QUIET_DAYS, standingByNumber, standingById, type Over, type PolicyAct, type Standing } from './standing.ts';

export interface GrantInput {
  /** The agent: its id, or the name of one of the grantor's own agents. */
  readonly agent: string;
  readonly scope?: string | undefined;
  /** A kind's prefix. */
  readonly kind?: string | undefined;
  readonly policy: readonly string[];
  /** The last day it is in force. */
  readonly ends: string;
  /** Days an item has had no change before the agent may close it. */
  readonly quiet?: number | undefined;
  readonly note?: string | undefined;
}

/** The longest note a grant carries. */
export const GRANT_NOTE_MAX = 2_000;

function people(p: Principal, what: string): void {
  if (p.module || isAgent(p)) throw forbidden(`${what} is a person's act; an agent or an app never makes it, so ask your person to make it on the Account page`);
}

/** Whether the caller answers for what a delegation covers: the scope's steward, or a person who writes the kind's workspace, or an admin. */
async function answersFor(ctx: AppContext, p: Principal, over: Over): Promise<boolean> {
  if (p.admin) return true;
  if ('scope' in over) return actsFor(ctx.db, p, (await maybe<{ steward: string | null }>(ctx.db, 'select steward from scopes where org_id = $1 and id = $2', [p.orgId, over.scope]))?.steward ?? undefined);
  const kind = await kindById(ctx.db, over.kindId);
  return !!kind && (await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === kind.workspace_id && w.role === 'author');
}

/** The agent a grant names: by id in the organization, or by name among the grantor's own agents. */
async function agentOf(db: Db, p: Principal, name: string): Promise<{ id: string; userId: string }> {
  const byId = await maybe<{ id: string; user_id: string }>(db, 'select id, user_id from agents where org_id = $1 and id = $2 and revoked_at is null', [p.orgId, name]);
  if (byId) return { id: byId.id, userId: byId.user_id };
  const mine = await db.query<{ id: string; user_id: string; name: string; host: string | null }>('select id, user_id, name, host from agents where user_id = $1 and revoked_at is null order by created_at desc', [p.userId]);
  const named = mine.filter((a) => a.name === name || agentLabel(a) === name);
  if (named.length === 1) return { id: named[0]!.id, userId: named[0]!.user_id };
  throw badRequest(`${named.length ? 'more than one' : 'no'} agent ${name}; name it by its id (${mine.map((a) => `${a.id} ${agentLabel(a)}`).join(', ') || 'you have no agents'})`);
}

export function policyOf(list: readonly string[]): PolicyAct[] {
  const out: PolicyAct[] = [];
  for (const a of list) {
    if (!(POLICY_ACTS as readonly string[]).includes(a)) throw badRequest(`policy: ${a} is not an act a delegation lists; the acts are ${POLICY_ACTS.join(', ')}`);
    if (!out.includes(a as PolicyAct)) out.push(a as PolicyAct);
  }
  if (!out.length) throw badRequest(`a policy lists at least one act: ${POLICY_ACTS.join(', ')}`);
  return out;
}

/** Grants a standing delegation and answers its number. */
export async function grantStanding(ctx: AppContext, p: Principal, input: GrantInput): Promise<Standing> {
  people(p, 'granting a standing delegation');
  if ((input.scope === undefined) === (input.kind === undefined)) throw badRequest('a delegation covers a scope (scope: payments) or a kind (kind: PLAN), and one of them');
  let over: Over;
  if (input.scope !== undefined) over = { scope: await checkScope(ctx.db, p.orgId, input.scope) };
  else {
    const kind = await kindByPrefix(ctx.db, p.orgId, input.kind!);
    if (!kind) throw new HttpError(404, `no kind ${input.kind}`);
    over = { kindId: kind.id };
  }
  if (!(await answersFor(ctx, p, over))) throw forbidden('scope' in over ? `only the steward of scope ${over.scope}, or an admin, grants a delegation over it` : `only a person who writes the workspace that holds kind ${input.kind}, or an admin, grants a delegation over it`);
  const policy = policyOf(input.policy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.ends) || Number.isNaN(Date.parse(input.ends))) throw badRequest(`ends: ${input.ends} is not a day; write it as YYYY-MM-DD`);
  if (input.ends < dayOf()) throw badRequest(`ends: ${input.ends} is past; a delegation ends today or later`);
  const quiet = input.quiet ?? QUIET_DAYS;
  if (!Number.isInteger(quiet) || quiet < 1 || quiet > 365) throw badRequest('quiet is a whole number of days, 1 to 365');
  const note = (input.note ?? '').trim();
  if (note.length > GRANT_NOTE_MAX) throw badRequest(`a delegation's note is at most ${GRANT_NOTE_MAX} characters`);
  const agent = await agentOf(ctx.db, p, input.agent.trim());
  return ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.delegations.' || $1))", [p.orgId]);
    const number = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from standing_delegations where org_id = $1', [p.orgId]))[0]!.n);
    const s = await appendStanding(tx, p.orgId, `delegation:${ulid()}`, undefined, { type: 'granted', number, agentId: agent.id, agentUser: agent.userId, over, policy, quietDays: quiet, ends: input.ends, note }, { userId: p.userId, agentId: null });
    ctx.log.info('delegation.granted', { number, agent: agent.id, policy: policy.length });
    return s;
  });
}

/** Revokes a delegation at once. Answers whether it changed anything. */
export async function revokeStanding(ctx: AppContext, p: Principal, n: number, reason?: string): Promise<{ standing: Standing; changed: boolean }> {
  if (p.module) throw forbidden('an app never revokes a delegation');
  const s = await standingByNumber(ctx.db, p.orgId, n);
  if (!s) throw new HttpError(404, `no ${DELEGATIONS}/${n}`);
  const may = s.grantedBy === p.userId || s.agentUser === p.userId || (await answersFor(ctx, p, s.over));
  if (!may) throw forbidden(`${DELEGATIONS}/${n} is revoked by the person who granted it, the steward or owner of what it covers, the agent's person, or an admin`);
  return ctx.db.transaction(async (tx) => {
    const before = (await standingById(tx, s.id, true))!;
    if (before.revokedAt) return { standing: before, changed: false };
    const after = await appendStanding(tx, p.orgId, s.id, before, { type: 'revoked', ...(reason?.trim() ? { reason: reason.trim().slice(0, GRANT_NOTE_MAX) } : {}) }, { userId: p.userId, agentId: p.agent?.id ?? null });
    ctx.log.info('delegation.revoked', { number: n });
    return { standing: after, changed: true };
  });
}
