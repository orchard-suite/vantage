/**
 * What AI cost, building beside talking, for a zoom of Analytics: each day
 * of its week, the twelve weeks it ends, and the week by person and by
 * workspace. It reads the same dollars as the dataset tables
 * (spend-tables.ts) and the limits.
 *
 * Money by person is a number about people (VAN-3094): a reader gets it
 * over the workspaces where they may read everyone's, and their own
 * everywhere. Talking, and what an AI gateway counted that no agent
 * reported, stand on no workspace, so only the estate and a reader's own
 * spend hold them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { PersonReach } from '../authz.ts';
import { personLabels } from '../auth/people.ts';
import { dayOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { allowance } from '../revise/limits.ts';
import { spaceLimits, spaceUse } from '../tracking/space-budget.ts';
import { spendFacts } from './spend-tables.ts';
import type { Lens, Zoom } from './read.ts';

export const SPEND_WEEKS = 12;

export interface Split {
  readonly building: number;
  readonly talking: number;
  /** What the gateway counted that no agent reported. */
  readonly unreported: number;
}

/** What AI cost in US dollars, for the reader who may see it. */
export interface Cost extends Split {
  /** Whether talking can stand here at all: at the estate, and in the reader's own spend across workspaces. */
  readonly talks: boolean;
  /** The seven days of the week, first to last. */
  readonly days: readonly (Split & { readonly day: string })[];
  /** Twelve weeks by their first day, the one read last. */
  readonly weeks: readonly (Split & { readonly week: string })[];
  /** The most first. */
  readonly people: readonly (Split & { readonly name: string })[];
  /** What was spent building in each workspace, the most first, and in none under no name. */
  readonly spaces: readonly { readonly name: string | null; readonly usd: number }[];
  /** How many of the zoom's workspaces it counts, when not all of them. */
  readonly counted?: number;
  /** This week only: the workspace's builder limit for the month under way, with what was used of it. */
  readonly month?: { readonly used: number; readonly limit: number };
  /** The reader's own week: what they may spend talking a day. */
  readonly daily?: number;
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

interface Fact {
  readonly day: string;
  readonly user_id: string | null;
  readonly space: string | null;
  readonly kind: 'building' | 'talking' | 'unreported';
  readonly usd: string;
}

function split(facts: readonly Fact[]): Split {
  const of = (kind: Fact['kind']): number => facts.reduce((n, f) => (f.kind === kind ? n + Number(f.usd) : n), 0);
  return { building: of('building'), talking: of('talking'), unreported: of('unreported') };
}

export const NOTHING: Split = { building: 0, talking: 0, unreported: 0 };
export const totalOf = (s: Split): number => s.building + s.talking + s.unreported;

function groups(facts: readonly Fact[], key: (f: Fact) => string | null): [string | null, Fact[]][] {
  const by = new Map<string | null, Fact[]>();
  for (const f of facts) by.set(key(f), [...(by.get(key(f)) ?? []), f]);
  return [...by];
}

/** What AI cost at a zoom, or undefined when the reader may not see it there or nothing was spent in the twelve weeks. */
export async function costOf(ctx: AppContext, p: Principal, z: Zoom, l: Pick<Lens, 'week' | 'mine'>, reach: PersonReach): Promise<Cost | undefined> {
  const spaces = l.mine || reach.everyone ? z.workspaces : reach.workspaces;
  const talks = l.mine ? z.kind === 'mine' || z.kind === 'estate' : z.kind === 'estate' && reach.everyone;
  if (!spaces.length && !talks) return undefined;
  const from = addDays(l.week, -7 * (SPEND_WEEKS - 1));
  const params: unknown[] = [p.orgId, from, addDays(l.week, 7), [...spaces, ...(talks ? [''] : [])]];
  let where = 'f.org_id = $1 and f.day >= $2::date and f.day < $3::date and f.workspace_id = any($4::text[])';
  if (z.scope) where += ` and f.scope = any($${params.push([...(z.under ?? [])])}::text[])`;
  if (l.mine) where += ` and f.user_id = $${params.push(p.userId)}`;
  const facts = await ctx.dbRead.query<Fact>(`select to_char(f.day, 'YYYY-MM-DD') as day, f.user_id, f.space, f.kind, sum(f.usd) as usd from ${spendFacts('$2', '$3')} where ${where} group by 1, 2, f.workspace_id, 3, 4 having sum(f.usd) > 0`, params);
  if (!facts.length) return undefined;
  const week = facts.filter((f) => f.day >= l.week);
  const names = await personLabels(ctx.dbRead, week.map((f) => f.user_id));
  const [month, daily] = await Promise.all([l.week === weekStart(dayOf()) && z.kind === 'workspace' && !l.mine ? monthOf(ctx, p, z.workspaces[0]!) : undefined, l.mine && talks ? allowance(ctx.dbRead, ctx.config, p.orgId, p.userId) : undefined]);
  return {
    ...split(week),
    talks,
    days: Array.from({ length: 7 }, (_, i) => addDays(l.week, i)).map((day) => ({ day, ...split(week.filter((f) => f.day === day)) })),
    weeks: Array.from({ length: SPEND_WEEKS }, (_, i) => addDays(from, 7 * i)).map((at) => ({ week: at, ...split(facts.filter((f) => f.day >= at && f.day < addDays(at, 7))) })),
    people: groups(week, (f) => f.user_id).map(([id, fs]) => ({ name: id ? (names.get(id) ?? 'a person') : fs.some((f) => f.kind === 'unreported') ? 'people not in Vantage' : 'nobody', ...split(fs) })).sort((a, b) => totalOf(b) - totalOf(a) || a.name.localeCompare(b.name)),
    spaces: groups(week.filter((f) => f.kind === 'building'), (f) => f.space).map(([name, fs]) => ({ name, usd: split(fs).building })).sort((a, b) => Number(a.name === null) - Number(b.name === null) || b.usd - a.usd),
    ...(spaces.length < z.workspaces.length ? { counted: spaces.length } : {}),
    ...(month ? { month } : {}),
    ...(daily?.daily != null ? { daily: daily.daily } : {}),
  };
}

async function monthOf(ctx: AppContext, p: Principal, space: string): Promise<Cost['month']> {
  const [{ every, own }, use] = await Promise.all([spaceLimits(ctx.dbRead, p.orgId), spaceUse(ctx.dbRead, p.orgId, space)]);
  const limit = own.get(space)?.month ?? every.month;
  return limit === undefined ? undefined : { used: use[0]?.month ?? 0, limit };
}
