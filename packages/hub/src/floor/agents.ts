/**
 * Agents as members (VAN-5017, VAN-2009): every agent the reader may see,
 * what it holds now, how it stands, and what its runs cost this month; and
 * one agent whole, with its runs, the items handed to it, and the standing
 * delegations people gave it. A reader sees an agent that acts for them,
 * one whose runs they can read, and, as an admin, every agent.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { dayOf, instantOf, timeZone } from '../day.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { standingState, type PolicyAct, type Standing } from '../tracking/standing.ts';
import { floorRuns, type FloorRun } from './read.ts';
import { spentByAgent } from '../tracking/spend.ts';
import { acts } from '../models/agent-acts.ts';
import { eventOf, keyed } from '../models/event-keys.ts';
import { overrides } from '../roles.ts';
import { lastUsedSql } from '../auth/agents.ts';

const DAY = 86_400_000;
/** How far back an agent's page reads its runs. */
export const AGENT_DAYS = 30;

export interface AgentCard {
  readonly id: string;
  readonly name: string;
  readonly host: string | null;
  readonly client: string;
  readonly person: { readonly id: string; readonly name: string };
  readonly since: string;
  readonly lastCalled: string | null;
  /** Its runs at work now and stopped before they finished, of those the reader may see. */
  readonly working: number;
  readonly stopped: number;
  /** When it last acted, of the runs the reader may see. */
  readonly lastRun: string | null;
  /** The items it claims now, and the items handed to it that wait. */
  readonly holds: readonly string[];
  readonly handed: readonly { readonly key: string; readonly title: string }[];
  readonly month: { readonly amount: number; readonly currency: string } | null;
}

/** What finishes priced, with what runs reported in US dollars added when the finishes priced in dollars too or priced nothing. */
function withReported(priced: { readonly amount: number; readonly currency: string } | undefined, reported: readonly { readonly usd: number }[]): { readonly amount: number; readonly currency: string } | null {
  const usd = reported.reduce((s, x) => s + x.usd, 0);
  const own = priced && priced.currency ? { amount: Number(priced.amount), currency: priced.currency } : null;
  if (!reported.length) return own;
  if (!own) return { amount: usd, currency: 'USD' };
  return own.currency === 'USD' ? { amount: own.amount + usd, currency: 'USD' } : own;
}

/** The first day of this month in the estate's time zone. */
const monthStart = (): Date => instantOf(Date.parse(`${dayOf().slice(0, 7)}-01T00:00:00Z`));

interface Row {
  readonly id: string;
  readonly name: string;
  readonly host: string | null;
  readonly client: string;
  readonly user_id: string;
  readonly person: string;
  readonly created_at: Date;
  readonly last_used_at: Date | null;
}

/** The agents the reader may see, each with what it holds and how it stands. */
export async function agentCards(ctx: AppContext, p: Principal, only?: string): Promise<AgentCard[]> {
  const vis = visibleWhere(blended(await reachOf(ctx, p)), 4);
  const since = new Date(Date.now() - AGENT_DAYS * DAY);
  const rows = await ctx.dbRead.query<Row>(
    `select a.id, a.name, a.host, a.client, a.user_id, coalesce(u.display_name, u.email, u.subject, 'a person') as person, a.created_at,
            ${lastUsedSql('a')} as last_used_at
       from agents a left join users u on u.id = a.user_id
      where a.org_id = $1 and a.revoked_at is null ${only ? `and a.id = $${5 + vis.params.length}` : ''}
        and ($2::boolean or a.user_id = $3 or exists (select 1 from runs r where r.org_id = $1 and r.agent_id = a.id and r.last_at >= $${4 + vis.params.length}
          and exists (select 1 from ${keyed('$1', "'run:' || r.id")} k ${eventOf('k', 'e')} join items i on i.id = e.item_id where ${vis.sql})))
      order by a.created_at`,
    // An admin opens any agent by its id; the Floor's list is theirs as anyone's (VAN-3132).
    [p.orgId, overrides(p) && only !== undefined, p.userId, ...vis.params, since, ...(only ? [only] : [])],
  );
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const runs = await floorRuns(ctx, p, { since, limit: 200 });
  // The Floor's read stops at its newest runs, so each agent's last run is asked for by itself: of the reader's own, every run; of another's, those the Floor shows.
  const own = rows.filter((r) => r.user_id === p.userId).map((r) => r.id);
  const [last, holds, handed, month] = await Promise.all([
    ctx.dbRead.query<{ agent: string; at: Date }>('select agent_id as agent, max(greatest(seen_at, last_at)) as at from runs where org_id = $1 and agent_id = any($2::text[]) group by agent_id', [p.orgId, own]),
    ctx.dbRead.query<{ agent: string; key: string }>(`select i.claim_agent as agent, i.key from items i where i.org_id = $1 and i.claim_agent = any($2::text[]) and i.claim_until > now() and ${visibleWhere(blended(await reachOf(ctx, p)), 3).sql} order by i.key`, [p.orgId, ids, ...vis.params]),
    ctx.dbRead.query<{ agent: string; key: string; title: string }>(`select i.delegated_agent as agent, i.key, i.title from items i where i.org_id = $1 and i.delegated_agent = any($2::text[]) and i.class in ('not-started', 'in-progress') and (i.claim_until is null or i.claim_until < now()) and ${visibleWhere(blended(await reachOf(ctx, p)), 3).sql} order by i.key`, [p.orgId, ids, ...vis.params]),
    ctx.dbRead.query<{ agent: string; amount: number; currency: string }>(
      `select a.agent_id as agent, sum(a.amount::double precision) as amount, min(a.currency) as currency
         from ${acts('$1')} a join items i on i.id = a.item_id where a.agent_id = any($2::text[]) and a.type = 'ran' and a.at >= $${3 + vis.params.length} and a.priced and ${visibleWhere(blended(await reachOf(ctx, p)), 3).sql}
        group by a.agent_id`,
      [p.orgId, ids, ...vis.params, monthStart()],
    ),
  ]);
  // What runs reported they spent (VAN-3065) adds to what their finishes priced, in US dollars.
  const reported = await spentByAgent(ctx.dbRead, p.orgId, ids, monthStart(), timeZone());
  const lastOf = new Map(last.map((r) => [r.agent, new Date(r.at).toISOString()]));
  return rows.map((a): AgentCard => {
    const mine = runs.filter((r) => r.agent.id === a.id);
    const m = withReported(month.find((x) => x.agent === a.id), reported.filter((x) => x.agent === a.id));
    return {
      id: a.id,
      name: a.name,
      host: a.host,
      client: a.client,
      person: { id: a.user_id, name: a.person },
      since: new Date(a.created_at).toISOString(),
      lastCalled: a.last_used_at ? new Date(a.last_used_at).toISOString() : null,
      working: mine.filter((r) => r.state === 'working').length,
      stopped: mine.filter((r) => r.state === 'stopped').length,
      lastRun: lastOf.get(a.id) ?? mine[0]?.heard ?? null,
      holds: holds.filter((h) => h.agent === a.id).map((h) => h.key),
      handed: handed.filter((h) => h.agent === a.id).map((h) => ({ key: h.key, title: h.title })),
      month: m,
    };
  });
}

/** A delegation as an agent's page shows it. */
export interface AgentDelegation {
  readonly number: number;
  readonly state: ReturnType<typeof standingState>;
  readonly over: { readonly kind: 'scope'; readonly id: string; readonly name: string } | { readonly kind: 'kind'; readonly address: string; readonly name: string };
  readonly policy: readonly PolicyAct[];
  readonly never: readonly PolicyAct[];
  readonly ends: string;
  readonly quietDays: number;
  readonly grantedBy: string;
  readonly grantedAt: string;
}

/** One agent whole: its card, its runs newest first, its spend by day this week, and its delegations. */
export interface AgentWhole {
  readonly card: AgentCard;
  readonly runs: readonly FloorRun[];
  readonly days: readonly { readonly day: string; readonly amount: number }[];
  readonly currency: string | null;
  readonly delegations: readonly AgentDelegation[];
}

/** An agent's delegations, newest first, with what each covers in words. */
export async function delegationsOf(ctx: AppContext, orgId: string, agentId: string): Promise<AgentDelegation[]> {
  const rows = await ctx.dbRead.query<{ number: number; scope: string | null; kind_id: string | null; policy: PolicyAct[]; never: PolicyAct[] | null; ends: string | Date; quiet_days: number; granted_by: string; granted_at: Date; revoked_at: Date | null; scope_name: string | null; address: string | null; kind_name: string | null; grantor: string | null }>(
    `select d.number, d.scope, d.kind_id, d.policy, d.never, d.ends, d.quiet_days, d.granted_by, d.granted_at, d.revoked_at, s.name as scope_name, k.address, k.name as kind_name, coalesce(u.display_name, u.email, u.subject) as grantor
       from standing_delegations d left join scopes s on s.org_id = d.org_id and s.id = d.scope left join item_kinds k on k.id = d.kind_id left join users u on u.id = d.granted_by
      where d.org_id = $1 and d.agent_id = $2 order by d.number desc limit 50`,
    [orgId, agentId],
  );
  return rows.map((r) => {
    const ends = r.ends instanceof Date ? r.ends.toISOString().slice(0, 10) : String(r.ends).slice(0, 10);
    return {
      number: Number(r.number),
      state: standingState({ revokedAt: r.revoked_at ? 'yes' : null, ends } satisfies Pick<Standing, 'revokedAt' | 'ends'>),
      over: r.scope !== null ? { kind: 'scope', id: r.scope, name: r.scope_name ?? r.scope } : { kind: 'kind', address: r.address ?? 'a deleted kind', name: r.kind_name ?? '' },
      policy: r.policy,
      never: r.never ?? [],
      ends,
      quietDays: Number(r.quiet_days),
      grantedBy: r.grantor ?? 'a person',
      grantedAt: new Date(r.granted_at).toISOString(),
    };
  });
}

/** One agent the reader may see, whole; a 404 for any other. */
export async function agentWhole(ctx: AppContext, p: Principal, id: string): Promise<AgentWhole> {
  const card = (await agentCards(ctx, p, id))[0];
  if (!card) throw new HttpError(404, `no agent ${id} you can see`);
  const runs = await floorRuns(ctx, p, { agent: id, since: new Date(Date.now() - AGENT_DAYS * DAY), limit: 60 });
  const week = await ctx.dbRead.query<{ day: string; amount: number; currency: string }>(
    `select to_char(a.at at time zone $3, 'YYYY-MM-DD') as day, sum(a.amount::double precision) as amount, min(a.currency) as currency
       from ${acts('$1')} a where a.agent_id = $2 and a.type = 'ran' and a.at >= now() - interval '7 days' and a.priced group by 1`,
    [p.orgId, id, timeZone()],
  );
  const reported = await spentByAgent(ctx.dbRead, p.orgId, [id], new Date(Date.now() - 7 * DAY), timeZone());
  const days = Array.from({ length: 7 }, (_, i) => dayOf(Date.now() - (6 - i) * DAY)).map((day) => {
    const d = withReported(week.find((w) => w.day === day), reported.filter((x) => x.day === day));
    return { day, amount: d?.amount ?? 0 };
  });
  const own = card.person.id === p.userId || overrides(p);
  const delegations = own || runs.length ? await delegationsOf(ctx, p.orgId, id) : [];
  return { card, runs, days, currency: week.find((w) => w.currency)?.currency ?? card.month?.currency ?? (reported.length ? 'USD' : null), delegations };
}

/** Whether a run is one the reader may see on the Floor. */
export async function runOnFloor(ctx: AppContext, p: Principal, id: string): Promise<FloorRun | undefined> {
  const agent = await maybe<{ agent_id: string | null }>(ctx.dbRead, 'select agent_id from runs where org_id = $1 and id = $2', [p.orgId, id]);
  if (!agent?.agent_id) return undefined;
  return (await floorRuns(ctx, p, { agent: agent.agent_id, since: new Date(0), conversations: true, limit: 200 })).find((r) => r.id === id);
}
