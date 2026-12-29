/**
 * What agents may spend building in a workspace, as its settings and the
 * Money room draw it: each span's limit with what was used of it, and
 * every workspace's limits in one table beside what each really used.
 * tracking/space-budget.ts keeps and counts them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { can } from '../roles.ts';
import { timeZone } from '../day.ts';
import { waitingIn, spaceLimits, spaceUse, type SpaceSpan, type SpaceUse } from '../tracking/space-budget.ts';
import { whole } from './money-days.ts';

type Limits = Partial<Record<SpaceSpan, number>>;

export interface BuilderLimit {
  readonly span: SpaceSpan;
  readonly label: string;
  /** The workspace's own limit, or null when it has the usual one. */
  readonly own: number | null;
  /** What it gets with none of its own: `$50`, or `No limit`. */
  readonly usual: string;
  /** What holds it, own or usual: `$200`, or `No limit`. */
  readonly amount: string;
  readonly line: string;
  /** How much of the limit is used, 0 to 100; absent with no limit. */
  readonly pct?: number;
}

/** A workspace's builder limits on its settings page. */
export interface BuilderLimitsModel {
  /** Whether the reader may change them: an admin. */
  readonly edit: boolean;
  readonly limits: readonly BuilderLimit[];
  /** The limit reached, in one line. */
  readonly full?: { readonly span: SpaceSpan; readonly line: string };
}

export interface BuilderLimitsData {
  readonly name: string;
  readonly edit: boolean;
  readonly every: Limits;
  readonly own: Limits;
  readonly use?: SpaceUse;
  /** The builders that wait while the limit holds. */
  readonly waiting: number;
  readonly now: Date;
}

export const monthName = (now: Date): string => now.toLocaleDateString('en-US', { timeZone: timeZone(), month: 'long' });

/** When a month's limit resets: `January 1`. */
function nextMonth(now: Date): string {
  const [y, m] = now.toLocaleDateString('en-CA', { timeZone: timeZone() }).split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
}

export function builderLimitsModel(d: BuilderLimitsData): BuilderLimitsModel {
  const u = d.use;
  const at = (span: SpaceSpan): { limit: number | undefined; used: number; full: boolean } => {
    const limit = d.own[span] ?? d.every[span];
    const used = (span === 'day' ? u?.today : u?.month) ?? 0;
    return { limit, used, full: limit !== undefined && used >= limit };
  };
  const line = (span: SpaceSpan): string => {
    const { limit, used, full } = at(span);
    const of = limit === undefined ? '' : ` of ${whole(limit)}`;
    if (span === 'month') return `${whole(used)}${of} used in ${monthName(d.now)}.`;
    const days = u?.normal != null && u.busiest != null ? ` A normal day is ${whole(u.normal)}, and the busiest ${full ? 'before today ' : ''}was ${whole(u.busiest)}.` : '';
    return `${whole(used)}${of} used today.${days}`;
  };
  const limits = (['day', 'month'] as const).map((span): BuilderLimit => {
    const { limit, used } = at(span);
    const usual = d.every[span];
    return {
      span,
      label: span === 'day' ? 'A day' : 'A month',
      own: d.own[span] ?? null,
      usual: usual === undefined ? 'No limit' : whole(usual),
      amount: limit === undefined ? 'No limit' : whole(limit),
      line: line(span),
      ...(limit === undefined ? {} : { pct: Math.min(100, Math.round((used / limit) * 100)) }),
    };
  });
  // The month's limit holds longest, so it is the one to raise.
  const full = at('month').full ? 'month' : at('day').full ? 'day' : undefined;
  const until = full === 'month' ? nextMonth(d.now) : 'midnight';
  const wait = d.waiting ? `${d.waiting} ${d.waiting === 1 ? 'builder waits' : 'builders wait'} until ${until}.` : `No new builder starts until ${until}.`;
  return { edit: d.edit, limits, ...(full ? { full: { span: full, line: `${d.name} reached its limit for ${full === 'day' ? 'today' : 'this month'}. ${wait}` } } : {}) };
}

/** A workspace's builder limits as its owner or an admin sees them. */
export async function builderLimits(ctx: AppContext, p: Principal, space: { readonly id: string; readonly name: string }, now = new Date()): Promise<BuilderLimitsModel> {
  const [{ every, own }, use, waiting] = await Promise.all([spaceLimits(ctx.dbRead, p.orgId), spaceUse(ctx.dbRead, p.orgId, space.id, now), waitingIn(ctx.dbRead, p.orgId, space.id)]);
  return builderLimitsModel({ name: space.name, edit: can(p, 'money', 'act'), every, own: own.get(space.id) ?? {}, ...(use[0] ? { use: use[0] } : {}), waiting, now });
}

/** A line of the Money room's table: a workspace, what it used, and its own limits. */
export interface SpaceLine {
  readonly slug: string;
  readonly name: string;
  readonly normal: string;
  readonly busiest: string;
  readonly month: string;
  readonly day: number | null;
  readonly monthly: number | null;
}

export interface SpaceTable {
  readonly every: { readonly day: number | null; readonly month: number | null };
  readonly lines: readonly SpaceLine[];
  /** What was spent building in no workspace, which only the company's cap holds. */
  readonly none?: Pick<SpaceLine, 'normal' | 'busiest' | 'month'>;
}

const used = (u: SpaceUse | undefined): Pick<SpaceLine, 'normal' | 'busiest' | 'month'> => ({ normal: u?.normal == null ? '' : whole(u.normal), busiest: u?.busiest == null ? '' : whole(u.busiest), month: whole(u?.month ?? 0) });

/** Every workspace with a cost or a limit of its own first, the most this month at the top, then the rest by name. A person's own workspace shows only when it has either. */
export function spaceTable(d: { readonly limits: { readonly every: Limits; readonly own: ReadonlyMap<string, Limits> }; readonly use: readonly SpaceUse[]; readonly spaces: readonly { readonly id: string; readonly slug: string; readonly name: string; readonly kind: string }[] }): SpaceTable {
  const by = new Map(d.use.map((u) => [u.space, u]));
  const rank = (id: string): number => (by.has(id) ? 0 : d.limits.own.has(id) ? 1 : 2);
  const none = by.get(null);
  return {
    every: { day: d.limits.every.day ?? null, month: d.limits.every.month ?? null },
    lines: d.spaces
      .filter((w) => w.kind === 'team' || rank(w.id) < 2)
      .sort((a, b) => rank(a.id) - rank(b.id) || (by.get(b.id)?.month ?? 0) - (by.get(a.id)?.month ?? 0) || a.name.localeCompare(b.name))
      .map((w) => ({ slug: w.slug, name: w.name, ...used(by.get(w.id)), day: d.limits.own.get(w.id)?.day ?? null, monthly: d.limits.own.get(w.id)?.month ?? null })),
    ...(none ? { none: used(none) } : {}),
  };
}
