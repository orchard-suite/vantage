/**
 * Granting, revoking, and taking an act under a grant. A person grants an
 * act by their own hand, signed in, for their own agents: never an agent,
 * an app, a token, or an admin for someone else, since a grant widens
 * what agents may do. It covers every agent acting for the person, or one
 * agent it names. The person revokes it, and it ends at once.
 *
 * Every gate that refuses an act to agents asks `agentAct`: a person's
 * own act passes; an agent's passes only under a grant in force from the
 * person it acts for, and `usedGrant` then writes down that it did.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { agentOf } from '../tracking/standing-write.ts';
import { ulid } from '../decisions/ulid.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { GRANT_ACTS, GRANT_WORDS, GRANTS, isGrantAct, type GrantAct } from './acts.ts';
import { appendGrant, grantByNumber, grantInForce, grantsOf, type Grant } from './store.ts';

/** The longest note a grant carries. */
export const GRANT_NOTE_MAX = 500;

/** Whether the caller is a person acting by their own hand, signed in: the only one who grants or revokes. */
export const ownHand = (p: Principal): boolean => !isAgent(p) && !p.module && !p.connector && !p.mirror && !p.viewAs && (p.via === 'session' || p.via === 'proxy');

export interface GrantInput {
  readonly act: string;
  /** One of the person's own agents, by id or name; absent for every agent acting for them. */
  readonly agent?: string | undefined;
  readonly note?: string | undefined;
}

/** Grants the person's agents one act. Granting one that holds already changes nothing. */
export async function grantAct(ctx: AppContext, p: Principal, input: GrantInput): Promise<{ grant: Grant; changed: boolean }> {
  if (!ownHand(p)) throw forbidden('a person grants their agents an act by their own hand, signed in; an agent, an app, or a token never grants one');
  if (!isGrantAct(input.act)) throw badRequest(`${input.act} is not an act a person grants their agents; the acts are ${GRANT_ACTS.join(', ')}`);
  const act: GrantAct = input.act;
  const note = (input.note ?? '').trim();
  if (note.length > GRANT_NOTE_MAX) throw badRequest(tooLong('note', note.length, `a grant's note is at most ${GRANT_NOTE_MAX} characters`));
  const agent = input.agent?.trim() ? await agentOf(ctx.db, p, input.agent.trim()) : null;
  if (agent && agent.userId !== p.userId) throw forbidden('a person grants an act only to their own agents');
  return ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.grants.' || $1))", [p.orgId]);
    const held = await grantInForce(tx, p.orgId, p.userId, act, agent?.id ?? null);
    if (held && (held.agentId === null || held.agentId === agent?.id)) return { grant: held, changed: false };
    const number = Number((await tx.query<{ n: number }>('select coalesce(max(number), 0) + 1 as n from act_grants where org_id = $1', [p.orgId]))[0]!.n);
    const grant = await appendGrant(tx, p.orgId, `grant:${ulid()}`, undefined, { type: 'granted', number, act, agentId: agent?.id ?? null, note }, { userId: p.userId, agentId: null });
    ctx.log.info('grant.granted', { number, act, agent: agent?.id ?? 'every' });
    return { grant, changed: true };
  });
}

/** Revokes a grant at once; only the person who granted it does. */
export async function revokeGrant(ctx: AppContext, p: Principal, n: number): Promise<{ grant: Grant; changed: boolean }> {
  if (!ownHand(p)) throw forbidden('a person revokes a grant by their own hand, signed in');
  return ctx.db.transaction(async (tx) => {
    const before = await grantByNumber(tx, p.orgId, n, true);
    if (!before || before.userId !== p.userId) throw new HttpError(404, `no ${GRANTS}/${n} of yours`);
    if (before.revokedAt) return { grant: before, changed: false };
    const grant = await appendGrant(tx, p.orgId, before.id, before, { type: 'revoked' }, { userId: p.userId, agentId: null });
    ctx.log.info('grant.revoked', { number: n, act: grant.act });
    return { grant, changed: true };
  });
}

/** The person's grants. */
export const myGrants = (ctx: AppContext, p: Principal): Promise<Grant[]> => grantsOf(ctx.dbRead, p.orgId, p.userId);

/**
 * Whether a grant can cover this caller: an agent acting for its person,
 * in a session or a background run of their own. Never an app, a job's
 * agent (which acts for its template, not a person), or someone viewing
 * as the person.
 */
const coverable = (p: Principal): boolean => isAgent(p) && !p.module && !p.connector && !p.viewAs && p.token?.scope.reach !== 'installs';

/**
 * The gate for an act the hub refuses to agents. A person's own act
 * answers null and passes. An agent's passes under its person's grant in
 * force, which it answers; after the act, call `usedGrant`. Otherwise it
 * is refused with `refused`, and the refusal says how the person grants it
 * once, or takes it as a step on a card.
 */
export async function agentAct(ctx: AppContext, p: Principal, act: GrantAct, refused: string): Promise<Grant | null> {
  if (!isAgent(p) && !p.module) return null;
  if (coverable(p)) {
    const g = await grantInForce(ctx.db, p.orgId, p.userId, act, p.agent?.id ?? null);
    if (g) return g;
  }
  if (!coverable(p)) throw forbidden(refused);
  throw forbidden(`${refused}. Your person may grant their agents this act once ("${GRANT_WORDS[act]}", at ${ctx.config.PUBLIC_URL}/settings/tokens#grants), and then you take it. Until then hand it to them as a step with act: ${act}; its card lets them do it or grant it in one press`);
}

/** Writes down an act an agent took under a grant: what, by which agent, in which run. */
export async function usedGrant(ctx: AppContext, p: Principal, g: Grant | null, what: string): Promise<void> {
  if (!g) return;
  await ctx.db.transaction(async (tx) => {
    const before = await grantByNumber(tx, p.orgId, g.number, true);
    if (!before) return;
    await appendGrant(tx, p.orgId, before.id, before, { type: 'used', what: what.slice(0, 300), agentId: p.agent?.id ?? null, run: p.agent || p.run || p.session ? runOf(p) : null }, { userId: p.userId, agentId: p.agent?.id ?? null });
  });
  ctx.log.info('grant.used', { number: g.number, act: g.act });
}
