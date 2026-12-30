/**
 * A panel's spend source (VAN-3081): what AI cost a department and all
 * under it, as one number with where the month is heading, as its parts
 * beside their limits, as weeks, or as building beside talking. Beside an
 * AI gateway it adds up to what the gateway counted for the scope's
 * people, with what no agent reported as a part of its own. It is a
 * total by scope and by space, which every signed-in person may read
 * (VAN-3094); it names nobody. `spend-tree.ts` says whose spend counts
 * where.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { addressesIn, peopleByAddress } from '../../auth/people.ts';
import { atText, dayOf, minuteText, monthStart, timeZone } from '../../day.ts';
import { RANGE_MS, type Range } from '../../dashboards/range.ts';
import { HttpError } from '../../http.ts';
import { weekStart } from '../../insights/work-facts.ts';
import { AI_SPEND } from '../../money/ai-spend.ts';
import { gatewayAsOf } from '../../money/gateway-spend.ts';
import { listScopes, type Scope } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { spaceLimits } from '../../tracking/space-budget.ts';
import { whole, wholes } from '../../web/money-days.ts';
import type { WidgetEnv } from '../read.ts';
import type { Frame, FrameColumn, FrameRow, FrameSeries } from './frame.ts';
import type { SpendWhat } from './names.ts';
import { childrenOf, monthOf, NOWHERE, partsOf, peoplePlaces, placed, spentOf, TALKING, under, UNREPORTED, type Part, type Placed, type SpendRow, type Tree } from './spend-tree.ts';

const USD = { kind: 'currency', currency: 'USD', whole: true } as const;
const SPENT: FrameColumn = { id: 'usd', title: 'Spent', kind: 'number', money: USD };

/** What stands beside a part no space's limit holds. */
const UNLIMITED: Readonly<Record<string, string>> = { [TALKING]: 'limited by person, not by program', [NOWHERE]: 'the agent named no program', [UNREPORTED]: 'the gateway counted it, and no agent said what it was for' };

/** The families a chart's parts take in turn; talking keeps its own, so it means the same in every chart. */
const FAMILIES = ['blue', 'orange', 'emerald', 'violet', 'teal', 'pink'] as const;
const DEPARTMENTS = ['blue', 'orange', 'emerald', 'amber', 'violet', 'teal', 'pink'] as const;
const paint = (family: string): string => `var(--path-${family})`;
const TALK_PAINT = paint('amber');
const OTHER: FrameSeries = { name: 'Other', paint: paint('slate') };
/** What no agent reported is striped wherever it is drawn: its size is known, and not its use. */
const BLANK: FrameSeries = { name: 'Not reported', paint: paint('slate'), hatch: true };

/** A space too small to see in a chart adds up in Other: under this part of all the weeks drawn. */
const SEEN = 0.01;

interface Known {
  readonly tree: Tree;
  readonly rows: readonly Placed[];
  /** The home space of a scope: the one bound to it, else the space it owns by its own name. */
  readonly homes: ReadonlyMap<string, { readonly id: string; readonly slug: string }>;
  /** The first week recorded whole. */
  readonly firstWeek: string;
  /** When the gateway was last read, where it could not be since. */
  readonly asOf?: Date;
}

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Every sum since `from`, placed on the tree. */
async function known(ctx: AppContext, p: Principal, from: Date, month: Date): Promise<Known> {
  const db = ctx.dbRead;
  const setting = await scopeSetting(db, p.orgId);
  const [scopes, spent, spaces, asOf] = await Promise.all([
    listScopes(db, p.orgId, setting.source),
    db.query<Omit<SpendRow, 'usd' | 'month'> & { usd: string; month: string; first: string }>(
      `select s.kind, w.id as space, w.name, w.slug, w.scope, case when w.id is null then s.who end as person, to_char(date_trunc('week', s.at at time zone $4), 'YYYY-MM-DD') as week,
              sum(s.usd) as usd, coalesce(sum(s.usd) filter (where s.at >= $3), 0) as month, to_char(min(s.at at time zone $4), 'YYYY-MM-DD') as first
         from ${AI_SPEND} s left join workspaces w on w.id = s.workspace_id and s.kind = 'building' and w.kind = 'team'
        where s.org_id = $1 and s.at >= $2 group by 1, 2, 3, 4, 5, 6, 7`,
      [p.orgId, from, month, timeZone()],
    ),
    db.query<{ id: string; slug: string; name: string; scope: string }>("select id, slug, name, scope from workspaces where org_id = $1 and kind = 'team' and disabled_at is null and scope is not null", [p.orgId]),
    gatewayAsOf(db, p.orgId),
  ]);
  const tree: Tree = { scopes, programs: setting.access?.programs ?? ['program'] };
  const people = [...new Set(spent.flatMap((r) => (r.person === null ? [] : [r.person])))];
  const [theirs, works] = people.length
    ? await Promise.all([
        db.query<{ person: string; groups: string[] }>('select m.user_id as person, array_agg(t.external_group) as groups from team_members m join teams t on t.id = m.team_id where t.org_id = $1 and t.external_group is not null and m.user_id = any($2::text[]) group by 1', [p.orgId, people]),
        db.query<{ person: string; scope: string }>('select distinct on (1) who.person, x.scope from unnest($2::text[]) who(person) join person_places x on x.org_id = $1 and (x.user_id = who.person or x.address = who.person) order by 1, x.address', [p.orgId, people]),
      ])
    : [[], []];
  const named = (s: Scope): string[] => addressesIn([s.steward, ...(s.stewardAddresses ?? [])]);
  const stewards = await peopleByAddress(db, p.orgId, scopes.flatMap(named));
  const leads = new Map(scopes.flatMap((s) => { const who = named(s).map((a) => stewards.get(a)).find((x) => x !== undefined); return who ? [[s.id, who] as const] : []; }));
  const homes = new Map(scopes.flatMap((s) => {
    const at = spaces.find((w) => w.slug === s.home) ?? spaces.find((w) => w.scope === s.id && w.name === s.name);
    return at ? [[s.id, { id: at.id, slug: at.slug }] as const] : [];
  }));
  const first = spent.reduce((a, r) => (r.first < a ? r.first : a), dayOf());
  const firstWeek = weekStart(first);
  return {
    tree,
    rows: placed(tree, spent.map((r) => ({ ...r, usd: Number(r.usd), month: Number(r.month) })), peoplePlaces(tree, new Map(theirs.map((r) => [r.person, r.groups])), leads, new Map(works.map((r) => [r.person, r.scope])))),
    homes,
    firstWeek: first === firstWeek ? firstWeek : addDays(firstWeek, 7),
    ...(asOf ? { asOf } : {}),
  };
}

const row = (key: string, values: readonly unknown[], more: Partial<FrameRow> = {}): FrameRow => ({ key, values, ...more });
const frame = (columns: readonly FrameColumn[], rows: readonly FrameRow[], more: Partial<Frame> = {}): Frame => ({ columns, rows, kept: rows.length, ...more });

/** This month so far, where it lands at the rate of the days gone, and what of it no agent reported; where the gateway could not be read since, how old its count is instead. */
function monthFrame(rows: readonly Placed[], day: string, asOf?: Date): Frame {
  const usd = monthOf(rows);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const pace = (usd / d) * new Date(Date.UTC(y, m, 0)).getUTCDate();
  const blank = monthOf(rows.filter((r) => r.kind === 'unreported'));
  const says = [
    `On pace for ${whole(pace)}`,
    ...(blank >= 1 && !asOf ? [`${whole(blank)} of it was not reported by an agent`] : []),
    ...(asOf ? [`As of ${dayOf(asOf) === day ? minuteText(asOf) : atText(asOf, day)}. The gateway could not be read since.`] : []),
  ];
  return frame([{ ...SPENT, quiet: true }, { id: 'pace', title: 'On pace for' }], [row('month', [usd, says.join('\n')])]);
}

const most = (a: Part, b: Part): number => monthOf(b.rows) - monthOf(a.rows) || a.name.localeCompare(b.name);

/** Each part this month, the most first, with its limit where it is a space's; the parts of a department sit under it, and whole dollars add up to the whole. */
function partsFrame(tree: Tree, s: Scope, parts: readonly Part[], limitOf: (space: string) => number | undefined): Frame {
  const kids = childrenOf(tree, s.id);
  const line = (p: Part, usd: number, parent?: string): FrameRow => row(parent ? `${parent}/${p.key}` : p.key, [p.name, usd, limitOf(p.key) ?? null], { ...(UNLIMITED[p.key] ? { says: UNLIMITED[p.key]! } : {}), ...(p.key === UNREPORTED ? { hatch: true } : {}), ...(parent ? { under: parent } : {}) });
  const spent = (ps: readonly Part[], to?: number): readonly { readonly p: Part; readonly usd: number }[] => {
    // Each department and the scope itself stay in the list with nothing spent; what one holds shows only once it spent.
    const shown = ps.filter((p) => (kids.length > 0 && to === undefined) || monthOf(p.rows) > 0).sort(most);
    const usd = wholes(shown.map((p) => monthOf(p.rows)), to);
    return shown.map((p, i) => ({ p, usd: usd[i]! }));
  };
  const rows = spent(parts).flatMap(({ p, usd }) => [line(p, usd), ...spent(p.parts ?? [], usd).map((k) => line(k.p, k.usd, p.key))]);
  const kind = kids[0]?.kind ?? 'program';
  return frame([{ id: 'part', title: kind[0]!.toUpperCase() + kind.slice(1) }, SPENT, { id: 'limit', title: 'Limit, a month', kind: 'number', money: USD }], rows, kids.length ? {} : { total: `All of the ${s.kind}` });
}

const weekWord = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Each week of the range by part, from the first recorded whole; a space too small to see, and building in none, add up in Other. */
function weeksFrame(tree: Tree, s: Scope, parts: readonly Part[], from: string, now: string): Frame {
  const weeks: string[] = [];
  for (let w = from; w <= now; w = addDays(w, 7)) weeks.push(w);
  const drawn = (p: Part): readonly Placed[] => p.rows.filter((r) => weeks.includes(r.week));
  const all = parts.reduce((n, p) => n + spentOf(drawn(p)), 0);
  const kids = childrenOf(tree, s.id);
  const ranked = [...parts].sort((a, b) => spentOf(drawn(b)) - spentOf(drawn(a)) || a.name.localeCompare(b.name));
  const named = kids.length ? ranked.slice(0, DEPARTMENTS.length) : ranked.filter((p) => p.key !== TALKING && p.key !== NOWHERE && p.key !== UNREPORTED && spentOf(drawn(p)) >= all * SEEN && all > 0).slice(0, FAMILIES.length);
  const talks = kids.length ? undefined : ranked.find((p) => p.key === TALKING);
  const blank = kids.length ? undefined : ranked.find((p) => p.key === UNREPORTED && spentOf(drawn(p)) > 0);
  const rest = ranked.filter((p) => !named.includes(p) && p !== talks && p !== blank && spentOf(drawn(p)) > 0);
  const series: FrameSeries[] = [...named.map((p, i) => ({ name: p.name, paint: paint((kids.length ? DEPARTMENTS : FAMILIES)[i]!) })), ...(talks ? [{ name: talks.name, paint: TALK_PAINT }] : []), ...(rest.length ? [OTHER] : []), ...(blank ? [BLANK] : [])];
  const groups: readonly (readonly Part[])[] = [...named.map((p) => [p]), ...(talks ? [[talks]] : []), ...(rest.length ? [rest] : []), ...(blank ? [[blank]] : [])];
  const said: Record<string, string> = {};
  const rows = weeks.flatMap((w) => {
    const usd = groups.map((g) => g.reduce((n, p) => n + spentOf(p.rows.filter((r) => r.week === w)), 0));
    const shown = wholes(usd);
    said[weekWord(w)] = `Week of ${weekWord(w)}: ${whole(usd.reduce((a, b) => a + b, 0))}`;
    return series.map((x, i) => row(`${w}/${x.name}`, [weekWord(w), x.name, shown[i]!]));
  });
  return frame([{ id: 'week', title: 'Week' }, { id: 'part', title: 'Part' }, SPENT], rows, { order: weeks.map(weekWord), series, said, totals: true });
}

/** Building beside talking this month, and what no agent said was either. */
function kindsFrame(rows: readonly Placed[]): Frame {
  const of = (kind: Placed['kind']): number => monthOf(rows.filter((r) => r.kind === kind));
  const [building, talking, blank] = wholes([of('building'), of('talking'), of('unreported')]);
  const some = of('unreported') > 0;
  return frame([{ id: 'kind', title: 'Building or talking' }, SPENT], [row('building', ['Building', building]), row('talking', ['Talking', talking]), ...(some ? [row('unreported', [BLANK.name, blank])] : [])], { series: [{ name: 'Building', paint: paint('blue') }, { name: 'Talking', paint: TALK_PAINT }, ...(some ? [BLANK] : [])] });
}

/** Where a scope's spend opens: the first dashboard of its home space, else that space; from that space itself, Analytics. */
async function opens(env: WidgetEnv, k: Known, s: Scope): Promise<string> {
  const home = k.homes.get(s.id);
  if (!home || home.slug === env.here) return `/analytics/${encodeURIComponent(s.id)}`;
  const [board] = await env.ctx.dbRead.query<{ slug: string }>("select slug from dashboards where workspace_id = $1 and slug <> 'overview' order by created_at, slug limit 1", [home.id]);
  return board ? `/w/${home.slug}/dashboards/${board.slug}` : `/w/${home.slug}`;
}

export async function spendFrame(env: WidgetEnv, source: { readonly scope: string; readonly what: SpendWhat }, range: Range, now: number): Promise<{ readonly frame: Frame; readonly title: string; readonly href: string; readonly hint?: string; readonly ranged?: boolean }> {
  const month = monthStart(now);
  const byWeek = source.what === 'weeks';
  const day = dayOf(now);
  // A whole week from its Monday, and a day of slack for the zone.
  const from = byWeek ? weekStart(dayOf(now - RANGE_MS[range])) : dayOf(month);
  const k = await env.once(`ai-spend:${from}`, () => known(env.ctx, env.p, byWeek ? new Date(Math.min(Date.parse(`${from}T00:00:00Z`) - 86_400_000, +month)) : month, month));
  const s = k.tree.scopes.find((x) => x.id === source.scope);
  if (!s) throw new HttpError(404, `no scope ${source.scope}; vantage_outline scopes lists them`);
  const rows = under(k.tree, k.rows, s.id);
  const base = { title: 'AI spend', href: await opens(env, k, s) };
  if (byWeek) {
    const start = k.firstWeek > from ? k.firstWeek : from;
    const last = weekStart(day);
    return { ...base, ranged: true, frame: weeksFrame(k.tree, s, partsOf(k.tree, rows, s, (x) => k.homes.get(x.id)?.id, false), start > last ? last : start, last) };
  }
  const hint = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  if (source.what === 'month') return { ...base, hint, frame: monthFrame(rows, day, k.asOf) };
  if (source.what === 'kinds') return { ...base, hint, frame: kindsFrame(rows) };
  const limits = await spaceLimits(env.ctx.dbRead, env.p.orgId);
  const spaces = new Set(rows.flatMap((r) => (UNLIMITED[r.on] ? [] : [r.on])));
  return { ...base, hint, frame: partsFrame(k.tree, s, partsOf(k.tree, rows, s, (x) => k.homes.get(x.id)?.id), (id) => (spaces.has(id) ? (limits.own.get(id)?.month ?? limits.every.month) : undefined)) };
}

/** The scopes a builder may pick: every one that rolls up, a parent before its own. */
export async function spendScopes(ctx: AppContext, p: Principal): Promise<{ readonly id: string; readonly title: string; readonly hint: string }[]> {
  const setting = await scopeSetting(ctx.dbRead, p.orgId);
  const programs = setting.access?.programs ?? ['program'];
  return (await listScopes(ctx.dbRead, p.orgId, setting.source)).filter((s) => !programs.includes(s.kind)).map((s) => ({ id: s.id, title: s.name, hint: s.kind }));
}
