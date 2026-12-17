/**
 * Granting and revoking standing delegations (VAN-2010). A scope's steward
 * grants one over that scope, and a kind's owner (a person who writes the
 * workspace that holds the kind) one over the kind, to one agent. A
 * person grants; an agent never does. The grantor, the steward or owner
 * of what it covers, the agent's person, or an admin revokes one, and it
 * ends at once. Each is one event, in one transaction.
 */
import { tooLong } from '@vantage/model/too-long';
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
import { kindById, kindNamed } from './kinds.ts';
import { appendStanding, DELEGATIONS, POLICY_ACTS, QUIET_DAYS, standingByNumber, standingById, type Over, type PolicyAct, type Standing } from './standing.ts';
import { overrides } from '../roles.ts';

export interface GrantInput {
  /** The agent: its id, or the name of one of the grantor's own agents. */
  readonly agent: string;
  readonly scope?: string | undefined;
  /** A kind's prefix. */
  readonly kind?: string | undefined;
  readonly policy: readonly string[];
  /** The acts it may never take, not even in a proposal. */
  readonly never?: readonly string[] | undefined;
  /** The last day it is in force. */
  readonly ends: string;
  /** Days an item has had no change before the agent may close it. */
  readonly quiet?: number | undefined;
  readonly note?: string | undefined;
}

/** The longest note a grant carries. */
export const GRANT_NOTE_MAX = 2_000;

function people(p: Principal, what: string): void {
  if (p.module || isAgent(p)) throw forbidden(`${what} is a person's act; an agent or an app never makes it, so ask your person to make it on your page for that agent`);
}

/** Whether the caller answers for what a delegation covers: the scope's steward, or a person who writes the kind's workspace, or an admin. */
async function answersFor(ctx: AppContext, p: Principal, over: Over): Promise<boolean> {
  if (overrides(p)) return true;
  if ('scope' in over) return actsFor(ctx.db, p, (await maybe<{ steward: string | null }>(ctx.db, 'select steward from scopes where org_id = $1 and id = $2', [p.orgId, over.scope]))?.steward ?? undefined);
  const kind = await kindById(ctx.db, over.kindId);
  return !!kind && (await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === kind.workspace_id && w.role === 'author');
}

/** The agent a grant names: by id in the organization, or by name among the grantor's own agents. */
export async function agentOf(db: Db, p: Principal, name: string): Promise<{ id: string; userId: string }> {
  const byId = await maybe<{ id: string; user_id: string }>(db, 'select id, user_id from agents where org_id = $1 and id = $2 and revoked_at is null', [p.orgId, name]);
  if (byId) return { id: byId.id, userId: byId.user_id };
  const mine = await db.query<{ id: string; user_id: string; name: string; host: string | null }>('select id, user_id, name, host from agents where user_id = $1 and revoked_at is null order by created_at desc', [p.userId]);
  const named = mine.filter((a) => a.name === name || agentLabel(a) === name);
  if (named.length === 1) return { id: named[0]!.id, userId: named[0]!.user_id };
  throw badRequest(`${named.length ? 'more than one' : 'no'} agent ${name}; name it by its id (${mine.map((a) => `${a.id} ${agentLabel(a)}`).join(', ') || 'you have no agents'})`);
}

/** The acts a list names, each once; `what` names the list in a refusal. */
function actsIn(list: readonly string[], what: string): PolicyAct[] {
  const out: PolicyAct[] = [];
  for (const a of list) {
    if (!(POLICY_ACTS as readonly string[]).includes(a)) throw badRequest(`${what}: ${a} is not an act a delegation lists; the acts are ${POLICY_ACTS.join(', ')}`);
    if (!out.includes(a as PolicyAct)) out.push(a as PolicyAct);
  }
  return out;
}

export function policyOf(list: readonly string[]): PolicyAct[] {
  const out = actsIn(list, 'policy');
  if (!out.length) throw badRequest(`a policy lists at least one act: ${POLICY_ACTS.join(', ')}`);
  return out;
}

/** The acts never taken, none of them also in the policy. */
export function neverOf(list: readonly string[] | undefined, policy: readonly PolicyAct[]): PolicyAct[] {
  const out = actsIn(list ?? [], 'never');
  const both = out.filter((a) => policy.includes(a));
  if (both.length) throw badRequest(`never: ${both.join(', ')} ${both.length === 1 ? 'is' : 'are'} also in the policy; an act is taken alone, asked first, or never`);
  return out;
}

/** A last day, checked: written YYYY-MM-DD, and today or later. */
function endsOf(ends: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ends) || Number.isNaN(Date.parse(ends))) throw badRequest(`ends: ${ends} is not a day; write it as YYYY-MM-DD`);
  if (ends < dayOf()) throw badRequest(`ends: ${ends} is past; a delegation ends today or later`);
  return ends;
}

const quietOf = (quiet: number | undefined): number => {
  const q = quiet ?? QUIET_DAYS;
  if (!Number.isInteger(q) || q < 1 || q > 365) throw badRequest('quiet is a whole number of days, 1 to 365');
  return q;
};

/** Grants a standing delegation and answers its number. */
export async function grantStanding(ctx: AppContext, p: Principal, input: GrantInput): Promise<Standing> {
  people(p, 'granting a standing delegation');
  if ((input.scope === undefined) === (input.kind === undefined)) throw badRequest('a delegation covers a scope (scope: payments) or a kind (kind: PLAN), and one of them');
  let over: Over;
  if (input.scope !== undefined) over = { scope: await checkScope(ctx.db, p.orgId, input.scope) };
  else {
    const kind = await kindNamed(ctx.db, p.orgId, input.kind!);
    if (!kind) throw new HttpError(404, `no kind ${input.kind}`);
    over = { kindId: kind.id };
  }
  if (!(await answersFor(ctx, p, over))) throw forbidden('scope' in over ? `only the steward of scope ${over.scope}, or an admin, grants a delegation over it` : `only a person who writes the space that holds kind ${input.kind}, or an admin, grants a delegation over it`);
  const policy = policyOf(input.policy);
  const never = neverOf(input.never, policy);
  const ends = endsOf(input.ends);
  const quiet = quietOf(input.quiet);
  const note = (input.note ?? '').trim();
  if (note.length > GRANT_NOTE_MAX) throw badRequest(tooLong('note', note.length, `a delegation's note is at most ${GRANT_NOTE_MAX} characters`));
  const agent = await agentOf(ctx.db, p, input.agent.trim());
  return ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.delegations.' || $1))", [p.orgId]);
    const number = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from standing_delegations where org_id = $1', [p.orgId]))[0]!.n);
    const s = await appendStanding(tx, p.orgId, `delegation:${ulid()}`, undefined, { type: 'granted', number, agentId: agent.id, agentUser: agent.userId, over, policy, ...(never.length ? { never } : {}), quietDays: quiet, ends, note }, { userId: p.userId, agentId: null });
    ctx.log.info('delegation.granted', { number, agent: agent.id, policy: policy.length });
    return s;
  });
}

/** New terms for a delegation in force. */
export interface ChangeInput {
  readonly policy: readonly string[];
  readonly never?: readonly string[] | undefined;
  readonly ends?: string | undefined;
  readonly quiet?: number | undefined;
}

/**
 * Changes the terms of a delegation in force: what its agent may do alone,
 * what never, how long an item is quiet before it may close it, and its
 * last day. Whoever may grant one over what it covers changes it, and the
 * grantor; what it covers and its agent stay, so a new reach is a new grant.
 */
export async function changeStanding(ctx: AppContext, p: Principal, n: number, input: ChangeInput): Promise<{ standing: Standing; changed: boolean }> {
  people(p, 'changing a standing delegation');
  const s = await standingByNumber(ctx.db, p.orgId, n);
  if (!s) throw new HttpError(404, `no ${DELEGATIONS}/${n}`);
  if (!(s.grantedBy === p.userId || (await answersFor(ctx, p, s.over)))) throw forbidden(`${DELEGATIONS}/${n} is changed by the person who granted it, the steward or owner of what it covers, or an admin`);
  const policy = policyOf(input.policy);
  const never = neverOf(input.never, policy);
  const ends = input.ends !== undefined ? endsOf(input.ends) : s.ends;
  const quiet = input.quiet !== undefined ? quietOf(input.quiet) : s.quietDays;
  return ctx.db.transaction(async (tx) => {
    const before = (await standingById(tx, s.id, true))!;
    if (before.revokedAt || before.ends < dayOf()) throw badRequest(`${DELEGATIONS}/${n} is no longer in force; grant a new one`);
    const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));
    if (same(before.policy, policy) && same(before.never, never) && before.ends === ends && before.quietDays === quiet) return { standing: before, changed: false };
    const after = await appendStanding(tx, p.orgId, s.id, before, { type: 'changed', policy, never, quietDays: quiet, ends }, { userId: p.userId, agentId: null });
    ctx.log.info('delegation.changed', { number: n, policy: policy.length, never: never.length });
    return { standing: after, changed: true };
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
