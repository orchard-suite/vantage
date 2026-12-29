/**
 * The Money room as the app draws it: what was used on AI in a month and
 * how much of it reached the hub, day by day and person by person, and
 * every limit with what it counts. Used is the AI gateway's count, read
 * from Tally; reported is what agent runs sent the hub (VAN-3200), and
 * beside a gateway only what runs paid by the token sent, since a
 * subscription's work passes no gateway. The
 * gap is what the gateway counted on the days a person reported nothing;
 * the two are never subtracted, because their counts differ. Beside them,
 * what each person's machines sent Tally (VAN-5091): three counts, never
 * added; a Tally read that fails leaves the machines out and says so,
 * never a count of nothing. A hub that reads no gateway shows what was
 * reported, and who ran agents without sending a cost.
 */
import type { MoneyFacts } from './money-data.ts';
import { spaceTable, type SpaceTable } from './builder-limits.ts';
import { addMonths, monthKey, monthStart, timeZone } from '../day.ts';
import { chartOf, coveredOf, fullMonth, linesOf, machOf, monthDays, ranGrid, repOf, threeGrid, usedGrid, usedOf, whole, wholes, type Chart, type Grid, type Line } from './money-days.ts';

/** Where a person connects the agent that reports what it spends. */
const CONNECT = '/tokens#connect';
/** How old the gateway's count may be before the room says it could not be read. */
const STALE_MS = 2 * 3_600_000;

export interface Notice {
  readonly bold: string;
  readonly line: string;
  readonly link?: { readonly label: string; readonly href: string };
}

export type LimitId = 'house' | 'spaces' | 'people' | 'ai-person' | 'ai-org' | 'builders';

export interface LimitRow {
  readonly id: LimitId;
  readonly name: string;
  readonly value: string;
  readonly warn?: boolean;
  readonly sub: string;
  readonly act: string;
}

/** What the limit editors start from and save to. */
export interface LimitsModel {
  readonly rows: readonly LimitRow[];
  readonly house: { readonly amount: number | null; readonly currency: string };
  readonly spaces: SpaceTable;
  readonly people: readonly { readonly id: string; readonly name: string; readonly amount: number; readonly currency: string }[];
  readonly ai: {
    readonly dailyUsd: number | null;
    readonly monthlyUsd: number | null;
    readonly orgMonthlyUsd: number | null;
    readonly own: readonly { readonly id: string; readonly name: string; readonly dailyUsd: number | null | undefined; readonly monthlyUsd: number | null | undefined; readonly blocked: boolean; readonly line: string }[];
  };
  readonly builders?: { readonly scope: string; readonly value: number | null };
  readonly everyone: readonly { readonly id: string; readonly name: string }[];
}

/** The room's head: the month shown, the months to pick from, and its CSV. */
export interface MoneyHead {
  readonly month: string;
  readonly months: readonly { readonly key: string; readonly label: string }[];
  readonly csv: string;
}

/** A line under the total: its bold part, then the rest. */
export interface HeroLine {
  readonly bold?: string;
  readonly rest?: string;
}

export interface MoneyModel extends MoneyHead {
  /** What Tally could not read lately: the gateway, the machines, or both. */
  readonly warns: readonly (Notice & { readonly why: string })[];
  readonly hero: { readonly big: string; readonly lede: string; readonly lines: readonly HeroLine[] };
  readonly chart: Chart;
  readonly grid: Grid;
  /** What the hub cannot count or its people miss, under the days: use never reported, cost never sent, sessions that started without their instructions. */
  readonly notices: readonly Notice[];
  readonly limits: LimitsModel;
  readonly foot: string;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const count = (n: number, low = false): string => {
  const w = WORDS[n] ?? String(n);
  return low ? w.toLowerCase() : w;
};
const people = (n: number): string => (n === 1 ? 'person' : 'people');

/** A gap of time in words: 12 minutes, 3 hours, 2 days. */
function span(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} ${min === 1 ? 'minute' : 'minutes'}`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.floor(h / 24);
  return `${d} days`;
}

/** A time as a person reads it in the estate's zone: 9:12 AM, or Dec 16, 9:12 AM on another day. */
function clock(at: Date, now: Date): string {
  const tz = timeZone();
  const day = (d: Date): string => d.toLocaleDateString('en-US', { timeZone: tz });
  const t = at.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  return day(at) === day(now) ? t : `${at.toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: 'numeric' })}, ${t}`;
}

const per = (span: string): string => (span === 'day' ? 'a day' : span === 'week' ? 'a week' : 'a month');

/** The sentence's last two words held together, so it never ends on one word alone. */
const keepLast = (s: string): string => s.replace(/ (\S+)$/, ' $1');

function capLine(f: MoneyFacts): string {
  return f.house ? `The agent cap is ${whole(f.house.amount)} ${per(f.house.span)}.` : 'No agent cap is set.';
}

/** Who used AI and reported nothing, in a sentence: people with no agents through the hub, people whose cost never arrives, and apps. */
function gapNotice(lines: readonly Line[]): Notice | undefined {
  const gaps = lines.filter((l) => usedOf(l) > 0 && usedOf(l) > coveredOf(l));
  if (!gaps.length) return undefined;
  const none = gaps.filter((l) => !l.app && !l.runs.size && !l.rep.size).length;
  const silent = gaps.filter((l) => !l.app && l.runs.size && !l.rep.size).length;
  const apps = gaps.some((l) => l.app);
  const parts: string[] = [];
  if (none && silent) parts.push(`${count(none)} ${people(none)} ${none === 1 ? 'runs' : 'run'} no agents through the hub; ${count(silent, true)} ${silent === 1 ? 'does' : 'do'}, and their cost never arrives.`);
  else if (none) parts.push(`${count(none)} ${people(none)} ${none === 1 ? 'runs' : 'run'} no agents through the hub.`);
  else if (silent) parts.push(`${count(silent)} ${people(silent)} ${silent === 1 ? 'runs' : 'run'} agents through the hub, and their cost never arrives.`);
  if (apps) parts.push('App keys report nothing.');
  if (!parts.length) parts.push('Some days of use came with no report.');
  return { bold: 'Every striped square is use the hub cannot count or stop.', line: parts.join(' '), ...(none || silent ? { link: { label: 'How they get it', href: CONNECT } } : {}) };
}

function ranNotice(lines: readonly Line[]): Notice | undefined {
  const ran = lines.filter((l) => !l.app && l.runs.size);
  const silent = ran.filter((l) => [...l.runs.values()].every((r) => !r.priced)).length;
  if (!silent) return undefined;
  return { bold: `${silent} of ${ran.length} ${people(ran.length)} ran agents and sent no cost.`, line: "Their agents' work reaches the hub, but its cost never arrives.", link: { label: 'How to fix it', href: CONNECT } };
}

/** Who ran agent sessions the plugin opened that never got their instructions: its start hook did not reach the hub. */
function stackNotice(lines: readonly Line[]): Notice | undefined {
  const ran = lines.filter((l) => !l.app && l.runs.size);
  const bare = ran.filter((l) => [...l.runs.values()].some((r) => r.unstacked > 0));
  if (!bare.length) return undefined;
  const n = bare.reduce((s, l) => s + [...l.runs.values()].reduce((t, r) => t + r.unstacked, 0), 0);
  return {
    bold: `${bare.length} of ${ran.length} ${people(ran.length)} ran ${n === 1 ? 'a session' : `${n} sessions`} that started without their instructions.`,
    line: `The plugin's start hook never reached the hub, so ${n === 1 ? 'it' : 'they'} worked without the estate's instructions or the person's own. Hover a day to see which.`,
    link: { label: 'How to fix it', href: CONNECT },
  };
}

const noticesOf = (...n: readonly (Notice | undefined)[]): Notice[] => n.filter((x): x is Notice => x !== undefined);

function limitsOf(f: MoneyFacts): LimitsModel {
  const name = new Map(f.members.map((m) => [m.id, m.name]));
  const a = f.ai.org;
  const lines = [a.dailyUsd !== null ? `${whole(a.dailyUsd)} a day` : '', a.monthlyUsd !== null ? `${whole(a.monthlyUsd)} a month` : ''].filter(Boolean);
  const caps = f.personCaps.map((c) => ({ ...c, name: name.get(c.id) ?? 'A person' })).sort((x, y) => x.name.localeCompare(y.name));
  const rows: LimitRow[] = [
    { id: 'house', name: 'Agent spend, whole company', value: f.house ? `${whole(f.house.amount)} ${per(f.house.span)}` : 'No cap', ...(f.house ? {} : { warn: true }), sub: `Counts agent work that reports a cost: ${whole(f.reported)} this month.`, act: f.house ? 'Change' : 'Set a cap' },
    { id: 'spaces', name: 'Builder spend, each space', value: spacesValue(f), sub: 'Counts builders on any computer. A space with no limit of its own gets the first line.', act: 'Change' },
    { id: 'people', name: 'Agent spend, each person', value: caps.length ? `${caps.length} ${caps.length === 1 ? 'person has' : 'people have'} a line` : 'No limit', sub: 'One person can be given a lower line.', act: caps.length ? 'Change' : 'Add a person' },
    { id: 'ai-person', name: 'Hub AI, each person', value: lines.length ? lines.join(', ') : 'No limit', sub: `Counts Sprout on any computer, and small helpers: ${whole(f.ai.usd)} this month.`, act: 'Change' },
    { id: 'ai-org', name: 'Hub AI, whole company', value: a.orgMonthlyUsd !== null ? `${whole(a.orgMonthlyUsd)} a month` : 'No limit', sub: a.orgMonthlyUsd !== null ? `Same count, everyone together: ${whole(f.ai.usd)} of ${whole(a.orgMonthlyUsd)}.` : `Same count, everyone together: ${whole(f.ai.usd)} this month.`, act: 'Change' },
    ...(f.builders ? [{ id: 'builders' as const, name: 'Builders at once', value: f.builders.value === null ? 'No limit' : String(f.builders.value), sub: 'Agents building at the same time.', act: 'Change' }] : []),
  ];
  return {
    rows,
    house: { amount: f.house?.amount ?? null, currency: f.house?.currency ?? 'USD' },
    spaces: spaceTable({ ...f.spaces, spaces: f.spaces.all }),
    people: caps,
    ai: {
      dailyUsd: a.dailyUsd,
      monthlyUsd: a.monthlyUsd,
      orgMonthlyUsd: a.orgMonthlyUsd,
      own: f.ai.own.map((o) => ({ id: o.userId, name: name.get(o.userId) ?? o.name, dailyUsd: o.dailyUsd, monthlyUsd: o.monthlyUsd, blocked: o.blocked, line: o.blocked ? 'Blocked' : ownLine(o.dailyUsd, o.monthlyUsd) })),
    },
    ...(f.builders ? { builders: f.builders } : {}),
    everyone: f.members.map((m) => ({ id: m.id, name: m.name })),
  };
}

/** The limits every workspace gets, or how many have their own. */
function spacesValue(f: MoneyFacts): string {
  const { every, own } = f.spaces.limits;
  if (own.size) return `${own.size} ${own.size === 1 ? 'space has its' : 'spaces have their'} own`;
  const all = [every.day !== undefined ? `${whole(every.day)} a day` : '', every.month !== undefined ? `${whole(every.month)} a month` : ''].filter(Boolean);
  return all.length ? all.join(', ') : 'No limit';
}

function ownLine(day: number | null | undefined, month: number | null | undefined): string {
  const say = (v: number | null | undefined, unit: 'day' | 'month'): string => (v == null ? `the usual ${unit === 'day' ? 'daily' : 'monthly'} limit` : `${whole(v)} a ${unit}`);
  return `${say(day, 'day')}, ${say(month, 'month')}`;
}

/** The head of either tab: the month, the twelve months to pick from, and the tab's CSV. */
export function moneyHead(month: string, now: Date, csv: string): MoneyHead {
  return { month, months: Array.from({ length: 12 }, (_, i) => monthKey(addMonths(monthStart(now), -i))).map((key) => ({ key, label: fullMonth(key, true) })), csv };
}

export function moneyModel(f: MoneyFacts): MoneyModel {
  const name = fullMonth(f.month);
  const { all, shown } = monthDays(f.month, f.today);
  const now = f.today.startsWith(f.month);
  const g = f.gateway;
  const keys = g.state === 'read' ? g.keys : [];
  const mc = f.machines;
  const three = g.state === 'read' && mc.state === 'read';
  const lines = linesOf(f, keys, three ? mc.value : []);
  const head = moneyHead(f.month, f.now, `/admin/money.csv?month=${f.month}`);
  const limits = limitsOf(f);
  const age = g.state === 'read' ? f.now.getTime() - g.read.getTime() : 0;
  const warns: MoneyModel['warns'][number][] = [];
  if (g.state === 'failed') warns.push({ bold: 'The gateway could not be read.', line: 'This page shows only what agents reported until it is.', why: g.error });
  else if (g.state === 'read' && age >= STALE_MS) warns.push({ bold: `The gateway could not be read for ${span(age)}.`, line: `Used is as of ${clock(g.read, f.now)}.`, why: g.error ?? `Tally answers, but it last read the gateway ${span(age)} ago.` });
  // Without the machines' count, the room shows the two it has, and never a machines count of nothing.
  if (g.state === 'read' && mc.state === 'failed') warns.push({ bold: "Tally's machine counts could not be read.", line: 'This page leaves out what machines sent until they are.', why: mc.error });
  if (g.state !== 'read') {
    const seen = lines.reduce((s, l) => s + repOf(l), 0);
    const notices = noticesOf(ranNotice(lines), stackNotice(lines));
    return {
      ...head,
      warns,
      hero: {
        big: whole(seen),
        lede: `reported by agents in ${name}.`,
        lines: [{ rest: keepLast(g.state === 'off' ? `This hub reads no AI gateway, so it shows only what agents reported. ${capLine(f)}` : `Until the gateway is read, this shows only what agents reported. ${capLine(f)}`) }],
      },
      chart: chartOf(lines, all, shown, false, now),
      grid: ranGrid(lines, shown),
      notices,
      limits,
      foot: 'Reported is what agents sent the hub.',
    };
  }
  const seen = lines.filter((l) => usedOf(l) > 0 || machOf(l) > 0 || repOf(l) > 0);
  const used = seen.map(usedOf);
  const total = Math.round(used.reduce((s, v) => s + v, 0));
  const gap = total - Math.round(seen.reduce((s, l) => s + coveredOf(l), 0));
  const pace = now ? (total / shown.length) * all.length : 0;
  const notices = noticesOf(gapNotice(seen), stackNotice(lines));
  const foot = `Used comes from the gateway, read ${age < 60_000 ? 'just now' : `${span(age)} ago`}.${three ? ' Machines is what their machines sent Tally.' : ''} Reported is what agents sent the hub.`;
  if (three) {
    // Three counts, each the truth for one thing (ORC-4016), never added.
    const blind = seen.filter((l) => !l.app && usedOf(l) > 0 && machOf(l) === 0);
    const blindUsd = blind.reduce((s, l) => s + usedOf(l), 0);
    return {
      ...head,
      warns,
      hero: {
        big: whole(total),
        lede: now ? `used so far in ${name}, as the gateway counted it. About ${whole(pace)} by ${name.slice(0, 3)} ${all.length} at this pace.` : `used in ${name}, as the gateway counted it.`,
        lines: [
          { bold: `Machines sent Tally ${whole(seen.reduce((s, l) => s + machOf(l), 0))} of agent work. Agents reported ${whole(seen.reduce((s, l) => s + repOf(l), 0))} to the hub.` },
          blind.length
            ? { bold: `${whole(blindUsd)} was used by ${count(blind.length, true)} ${people(blind.length)} whose machines send Tally nothing.`, rest: keepLast(` ${capLine(f)}`) }
            : { bold: 'Every person who used it has a machine that sends Tally.', rest: keepLast(` ${capLine(f)}`) },
        ],
      },
      chart: chartOf(seen, all, shown, true, now, true),
      grid: threeGrid(seen, shown, wholes(used)),
      notices,
      limits,
      foot,
    };
  }
  return {
    ...head,
    warns,
    hero: {
      big: whole(total),
      lede: now ? `used so far in ${name}. About ${whole(pace)} by ${name.slice(0, 3)} ${all.length} at this pace.` : `used in ${name}.`,
      lines: [{ rest: keepLast(`${gap > 0 ? `${whole(gap)} of it was never reported to the hub.` : 'All of it was reported to the hub.'} ${capLine(f)}`) }],
    },
    chart: chartOf(seen, all, shown, true, now),
    grid: usedGrid(seen, shown, wholes(used)),
    notices,
    limits,
    foot,
  };
}

/** A cell as CSV: quoted when it must be, and never read as a formula. */
export const cell = (s: string): string => {
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/**
 * Each person's and app's days as CSV: what the gateway counted (empty with
 * no gateway), what their machines sent Tally (empty when Tally's machine
 * counts are not read, and for an app), what was reported, and their runs.
 */
export function moneyCsv(f: MoneyFacts): string {
  const { shown } = monthDays(f.month, f.today);
  const g = f.gateway;
  const mc = f.machines;
  const lines = linesOf(f, g.state === 'read' ? g.keys : [], mc.state === 'read' ? mc.value : []);
  const out = ['who,kind,day,used_usd,machines_usd,reported_usd,runs,runs_with_cost,runs_without_instructions'];
  for (const l of lines)
    for (const d of shown) {
      const used = l.used.get(d) ?? 0;
      const mach = l.mach.get(d) ?? 0;
      const rep = l.rep.get(d) ?? 0;
      const r = l.runs.get(d);
      if (!used && !mach && !rep && !r) continue;
      out.push([cell(l.name), l.app ? 'app' : 'person', d, g.state === 'read' ? used.toFixed(2) : '', mc.state === 'read' && !l.app ? mach.toFixed(2) : '', rep.toFixed(2), String(r?.runs ?? 0), String(r?.priced ?? 0), String(r?.unstacked ?? 0)].join(','));
    }
  return `${out.join('\n')}\n`;
}
