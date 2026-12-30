/**
 * What the Money room reads for a month: what the AI gateway counted for
 * each person and app and what each person's machines sent Tally (both
 * from Tally, when the hub reads one), what each
 * person's agent runs reported each day and how many runs they started,
 * and every limit the room shows with what it counts now: the house's cap
 * on agents, each workspace's on its builders, each person's, the hub model's limits, and builders at once.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { budgetsOn, liveSpent, type Budget } from '../tracking/budget.ts';
import { addMonths, dayOf, monthKey, timeZone } from '../day.ts';
import { orgLimits, personLimits, type OrgLimits, type PersonLimits } from '../revise/limits.ts';
import type { Db } from '../db/db.ts';
import { mailOf, people } from '../shared/facts.ts';
import { RulesSchema } from '../steering/rules.ts';
import { gatewayRead, type GatewayRead } from '../money/gateway.ts';
import { machinesRead, type MachinesRead } from '../money/machines.ts';
import { spaceLimits, spaceUse, type SpaceUse } from '../tracking/space-budget.ts';
import { personDays, type PersonDay } from '../money/days.ts';

export interface Member {
  readonly id: string;
  readonly name: string;
  /** Every mail address they are known by, lowercased: a gateway or a machine may know them by any (VAN-3024). */
  readonly addresses: readonly string[];
}

/** Everybody the hub knows, by name, with every address money is counted under. */
export async function membersOf(db: Db, orgId: string): Promise<readonly (Member & { readonly left: boolean })[]> {
  const folk = await people(db, orgId);
  const mail = mailOf(folk);
  return folk.everyone.map((u) => ({ id: u.id, name: u.displayName ?? u.email ?? u.subject, addresses: mail.get(u.id) ?? [], left: u.disabled })).sort((a, b) => a.name.localeCompare(b.name));
}

export interface MoneyFacts {
  /** YYYY-MM. */
  readonly month: string;
  /** Today, YYYY-MM-DD, in the estate's zone. */
  readonly today: string;
  readonly gateway: GatewayRead;
  /** What each person's machines sent Tally (VAN-5091). */
  readonly machines: MachinesRead;
  readonly days: readonly PersonDay[];
  readonly members: readonly Member[];
  /** What the house cap counts this month: agent runs' own reports (VAN-3200). */
  readonly reported: number;
  /** The house's money cap on every agent, when one is set. */
  readonly house?: Budget;
  /** Each person's own money cap on their agents. */
  readonly personCaps: readonly { readonly id: string; readonly amount: number; readonly currency: string }[];
  /** What agents may spend building in each workspace, and what each used. */
  readonly spaces: { readonly limits: Awaited<ReturnType<typeof spaceLimits>>; readonly use: readonly SpaceUse[]; readonly all: readonly { readonly id: string; readonly slug: string; readonly name: string; readonly kind: string }[] };
  /** The hub model's limits, each person's own, and what it cost this month. */
  readonly ai: { readonly org: OrgLimits; readonly own: readonly PersonLimits[]; readonly usd: number };
  /** Builders at once on the root scope, which holds the estate's (VAN-3200); absent with no scope tree. */
  readonly builders?: { readonly scope: string; readonly value: number | null };
  readonly now: Date;
}

export async function moneyFacts(ctx: AppContext, p: Principal, month: Date, now = new Date()): Promise<MoneyFacts> {
  const db = ctx.dbRead;
  const end = addMonths(month, 1);
  const key = monthKey(month);
  const [gateway, machines, days, members, reported, house, caps, org, own, ai, root, limits, use, spaces] = await Promise.all([
    gatewayRead(ctx, key, now.getTime()),
    machinesRead(ctx, key, now.getTime()),
    personDays(db, p.orgId, month, end, timeZone()),
    membersOf(db, p.orgId),
    liveSpent(db, p.orgId, { house: true }, month, end),
    budgetsOn(db, p.orgId, [{ house: true }]),
    db.query<{ id: string; amount: string; currency: string | null }>("select substr(subject, 8) as id, amount::text, currency from budgets where org_id = $1 and subject like 'person:%' and measure = 'money'", [p.orgId]),
    orgLimits(db, ctx.config, p.orgId),
    personLimits(db, p.orgId),
    db.query<{ usd: string }>('select coalesce(sum(cost_usd), 0)::text as usd from ai_use where org_id = $1 and created_at >= $2 and created_at < $3', [p.orgId, month, end]),
    db.query<{ id: string; rules: unknown }>('select c.id, s.rules from scopes c left join steering s on s.org_id = c.org_id and s.scope = c.id where c.org_id = $1 and c.parent is null order by c.id limit 1', [p.orgId]),
    spaceLimits(db, p.orgId),
    spaceUse(db, p.orgId, undefined, now),
    db.query<{ id: string; slug: string; name: string; kind: string }>("select id, slug, name, kind from workspaces where org_id = $1 and disabled_at is null and kind <> 'area' order by name", [p.orgId]),
  ]);
  const cap = house.find((b) => b.measure === 'money');
  const r = root[0];
  return {
    month: key,
    today: dayOf(now),
    gateway,
    machines,
    days,
    members: members.filter((m) => !m.left),
    reported: reported.usd,
    ...(cap ? { house: cap } : {}),
    personCaps: caps.map((c) => ({ id: c.id, amount: Number(c.amount), currency: c.currency ?? 'USD' })),
    spaces: { limits, use, all: spaces },
    ai: { org, own, usd: Number(ai[0]?.usd ?? 0) },
    ...(r ? { builders: { scope: r.id, value: RulesSchema.catch({}).parse(r.rules ?? {}).builders ?? null } } : {}),
    now,
  };
}
