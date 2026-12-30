/**
 * The Money room's month, day by day: who used AI each day and whether
 * they reported it, as the gateway and the hub count it. A person's day
 * is covered when they reported anything that day; what the gateway
 * counted on a day nobody reported is the gap. With Tally's machine
 * counts beside it, a day also says whether the person's machine sent it
 * (VAN-5091): three counts, never added. Without a gateway, the days say
 * who ran agents and who of them sent a cost.
 */
import type { GatewayKey } from '../money/gateway.ts';
import type { MachinePerson } from '../money/machines.ts';
import type { MoneyFacts } from './money-data.ts';
import { monthName } from './spend-words.ts';

export type CellTone = 'rep' | 'hub' | 'mach' | 'gap' | 'ran' | '';

/** One row of the grid: a person or an app, their month's total, and a cell for each day. */
export interface GridRow {
  readonly name: string;
  readonly total: string;
  readonly cells: readonly { readonly tone: CellTone; readonly title: string }[];
  /** What the person's machines sent Tally and what the hub heard, in the room with three counts. */
  readonly also?: { readonly machines: string; readonly hub: string };
}

export interface Grid {
  readonly title: string;
  readonly sub: string;
  /** Each day's number; `show` keeps it on a phone, `mark` is the first day with a report. */
  readonly head: readonly { readonly n: number; readonly show: boolean; readonly mark: boolean }[];
  readonly rows: readonly GridRow[];
  readonly legend: readonly { readonly tone: CellTone; readonly label: string }[];
  /** The three counts' columns, when the room shows them: each row's total is the first. */
  readonly cols?: readonly [string, string, string];
  /** App keys, under the people, with Used alone: no machine sends an app's use. */
  readonly apps?: { readonly sub: string; readonly rows: readonly { readonly name: string; readonly total: string }[] };
}

/** A day's bars as shares of the chart's height, 0 to 100. */
export interface ChartDay {
  readonly used?: number;
  /** What machines sent Tally, in the room with three counts. */
  readonly mach?: number;
  readonly rep?: number;
  readonly pace?: number;
}

export interface Chart {
  readonly label: string;
  /** Every day of the month, those to come with only a pace. */
  readonly days: readonly ChartDay[];
  readonly start: string;
  readonly end: string;
  /** The first day with a report, as a share of the width. */
  readonly mark?: { readonly at: number; readonly label: string };
  /** The end of today, as a share of the width; absent for a month gone by. */
  readonly today?: number;
  readonly legend: readonly { readonly key: 'used' | 'mach' | 'seen' | 'pace'; readonly label: string }[];
  readonly finding?: string;
}

/** Whole dollars, as the room shows them: `<$1` for a little, `$0` for nothing. */
export function whole(n: number): string {
  if (n > 0 && n < 1) return '<$1';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** Whole dollars for rows that add up to the rounded whole, or to `to` where a figure beside them said it: largest remainder, rows under a dollar left as they are. */
export function wholes(values: readonly number[], to?: number): number[] {
  const big = values.map((v, i) => ({ v, i })).filter((x) => x.v >= 1);
  const target = Math.round((to ?? values.reduce((s, v) => s + v, 0)) - values.filter((v) => v < 1).reduce((s, v) => s + v, 0));
  const out = values.map((v) => (v >= 1 ? Math.floor(v) : v));
  let left = target - big.reduce((s, x) => s + Math.floor(x.v), 0);
  for (const x of [...big].sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)))) {
    if (left <= 0) break;
    out[x.i]! += 1;
    left -= 1;
  }
  return out;
}

/** The month's days, YYYY-MM-DD: up to today in this month, every day in one gone by. */
export function monthDays(month: string, today: string): { readonly all: readonly string[]; readonly shown: readonly string[] } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const all = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  return { all, shown: today.startsWith(month) ? all.filter((d) => d <= today) : all };
}

export const dayName = (day: string): string => `${monthName(day.slice(0, 7)).slice(0, 3)} ${Number(day.slice(8))}`;

/** A YYYY-MM as its whole month name, with its year when `year` is set: December, December 2026. */
export const fullMonth = (key: string, year = false): string => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 15)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) });

/** A gateway key's name: a person's, from the hub's members, else an app's, from the key's own words. */
export function appName(key: string): string {
  const parts = key.split('--').filter(Boolean);
  if (parts.at(-2) === 'vantage' && parts.at(-1) === 'sprout') return 'Sprout, this hub';
  if (parts.length >= 4) return parts.slice(-2).join(' ');
  return (parts.at(-1) ?? key).replace(/-(prod|production|dev|test|stage|staging)$/, '').replaceAll('-', ' ');
}

/** One row's days: what the gateway counted and what was reported, by day. */
export interface Line {
  readonly name: string;
  /** The hub member, when it is one. */
  readonly id?: string;
  readonly app: boolean;
  readonly used: Map<string, number>;
  /** What the person's machines sent Tally. */
  readonly mach: Map<string, number>;
  readonly rep: Map<string, number>;
  /** Each day's agent starts: how many, how many sent a cost, and how many started without their instructions. */
  readonly runs: Map<string, { runs: number; priced: number; unstacked: number }>;
}

const sum = (m: ReadonlyMap<string, number>): number => [...m.values()].reduce((s, v) => s + v, 0);
export const usedOf = (l: Line): number => sum(l.used);
export const repOf = (l: Line): number => sum(l.rep);
export const machOf = (l: Line): number => sum(l.mach);
/** What the gateway counted on the days the line reported anything. */
export const coveredOf = (l: Line): number => [...l.used].reduce((s, [d, v]) => s + ((l.rep.get(d) ?? 0) > 0 ? v : 0), 0);

/** Every person and app with use, machine work, reports, or runs in the month, people first, each by what they used. */
export function linesOf(f: Pick<MoneyFacts, 'members' | 'gateway' | 'days'>, keys: readonly GatewayKey[], machines: readonly MachinePerson[] = []): Line[] {
  const byEmail = new Map(f.members.flatMap((m) => (m.email ? [[m.email, m] as const] : [])));
  const byName = new Map(f.members.map((m) => [m.name.toLowerCase(), m]));
  const byId = new Map(f.members.map((m) => [m.id, m]));
  const people = new Map<string, Line>();
  const line = (k: string, name: string, id?: string): Line => {
    let l = people.get(k);
    if (!l) people.set(k, (l = { name, ...(id ? { id } : {}), app: false, used: new Map(), mach: new Map(), rep: new Map(), runs: new Map() }));
    return l;
  };
  const apps: Line[] = [];
  for (const k of keys) {
    if (k.person) {
      const m = byEmail.get(k.person);
      const l = m ? line(m.id, m.name, m.id) : line(`@${k.person}`, k.person.split('@')[0]!);
      for (const [d, v] of k.days) l.used.set(d, (l.used.get(d) ?? 0) + v);
    } else apps.push({ name: appName(k.key), app: true, used: new Map(k.days), mach: new Map(), rep: new Map(), runs: new Map() });
  }
  // A machine's person is a member by email, else by name; else their email, their owner's name, or the machines themselves.
  for (const p of machines) {
    const m = p.person.includes('@') ? byEmail.get(p.person) : byName.get(p.person.toLowerCase());
    const l = m ? line(m.id, m.name, m.id) : p.person.includes('@') ? line(`@${p.person}`, p.person.split('@')[0]!) : line(`~${p.person || p.machines.join(', ')}`, p.person || p.machines.join(', '));
    for (const [d, v] of p.days) l.mach.set(d, (l.mach.get(d) ?? 0) + v);
  }
  // Against a gateway's count, only work paid by the token: a subscription's passes no gateway.
  const read = f.gateway.state === 'read';
  for (const d of f.days) {
    const l = line(d.person, byId.get(d.person)?.name ?? 'A person', d.person);
    const rep = read ? d.metered : d.usd;
    if (rep > 0) l.rep.set(d.day, rep);
    if (d.runs) l.runs.set(d.day, { runs: d.runs, priced: d.priced, unstacked: d.unstacked });
  }
  const order = (a: Line, b: Line): number => usedOf(b) - usedOf(a) || machOf(b) - machOf(a) || repOf(b) - repOf(a) || a.name.localeCompare(b.name);
  return [...[...people.values()].sort(order), ...apps.sort(order)];
}

/** The first day in the month anyone reported anything. */
export const firstReport = (lines: readonly Line[], days: readonly string[]): number => days.findIndex((d) => lines.some((l) => (l.rep.get(d) ?? 0) > 0));

function head(days: readonly string[], mark: number): Grid['head'] {
  return days.map((d, i) => ({ n: Number(d.slice(8)), show: i === 0 || i === days.length - 1 || i === mark, mark: i === mark }));
}

/** Who used AI each day, and whether they reported it: the gateway's grid. */
export function usedGrid(lines: readonly Line[], days: readonly string[], totals: readonly number[]): Grid {
  const mark = firstReport(lines, days);
  return {
    title: 'Who used it, each day',
    sub: "Each square is one person's day. Orange: they reported to the hub that day. Striped: they used AI and reported nothing.",
    head: head(days, mark > 0 ? mark : -1),
    rows: lines.map((l, i) => ({
      name: l.name,
      total: whole(totals[i] ?? 0),
      cells: days.map((d) => {
        const used = l.used.get(d) ?? 0;
        const rep = l.rep.get(d) ?? 0;
        return { tone: rep > 0 ? 'rep' : used > 0 ? 'gap' : '', title: used || rep ? `${dayName(d)}: ${whole(used)} used${rep ? `, ${whole(rep)} reported` : ''}` : `${dayName(d)}: no use` };
      }),
    })),
    legend: [
      { tone: 'rep', label: 'Reported that day' },
      { tone: 'gap', label: 'Used, nothing reported' },
      { tone: '', label: 'No use' },
    ],
  };
}

/** Who used AI each day, and who counted it: the hub, their machine, or only the gateway (VAN-5091). People first, then app keys with Used alone. */
export function threeGrid(lines: readonly Line[], days: readonly string[], totals: readonly number[]): Grid {
  const at = lines.map((l, i) => ({ l, total: totals[i] ?? 0 }));
  return {
    title: 'Who used it, each day',
    sub: "Each square is one person's day. Blue: the hub heard it. Purple: their machine sent it to Tally, the hub did not. Striped: only the gateway saw it.",
    head: head(days, -1),
    rows: at
      .filter((x) => !x.l.app)
      .map(({ l, total }) => ({
        name: l.name,
        total: whole(total),
        also: { machines: whole(machOf(l)), hub: whole(repOf(l)) },
        cells: days.map((d) => {
          const used = l.used.get(d) ?? 0;
          const mach = l.mach.get(d) ?? 0;
          const rep = l.rep.get(d) ?? 0;
          const said = [`${whole(used)} used`, ...(mach ? [`${whole(mach)} on machines`] : []), ...(rep ? [`${whole(rep)} reported`] : [])].join(', ');
          return { tone: rep > 0 ? 'hub' : mach > 0 ? 'mach' : used > 0 ? 'gap' : '', title: used || mach || rep ? `${dayName(d)}: ${said}` : `${dayName(d)}: no use` };
        }),
      })),
    legend: [],
    cols: ['Used', 'Machines', 'Hub'],
    apps: { sub: 'App keys: no machine sends these, so only the gateway counts them.', rows: at.filter((x) => x.l.app).map(({ l, total }) => ({ name: l.name, total: whole(total) })) },
  };
}

/** Who ran agents each day, and whether they sent a cost: the grid with no gateway. */
export function ranGrid(lines: readonly Line[], days: readonly string[]): Grid {
  const ran = lines.filter((l) => !l.app && (l.runs.size || l.rep.size)).sort((a, b) => repOf(b) - repOf(a) || runsOf(b) - runsOf(a) || a.name.localeCompare(b.name));
  return {
    title: 'Who ran agents, each day',
    sub: "Each square is one person's day. Orange: they reported a cost. Outlined: they ran agents and sent no cost.",
    head: head(days, firstReport(lines, days)),
    rows: ran.map((l) => ({
      name: l.name,
      total: whole(repOf(l)),
      cells: days.map((d) => {
        const r = l.runs.get(d) ?? { runs: 0, priced: 0, unstacked: 0 };
        const rep = l.rep.get(d) ?? 0;
        return { tone: rep > 0 ? 'rep' : r.runs ? 'ran' : '', title: r.runs || rep ? `${dayName(d)}: ${r.runs} agent ${r.runs === 1 ? 'start' : 'starts'}, ${r.priced} sent a cost${r.unstacked ? `, ${r.unstacked} started without their instructions` : ''}${rep ? `, ${whole(rep)}` : ''}` : `${dayName(d)}: no agent work` };
      }),
    })),
    legend: [
      { tone: 'rep', label: 'Reported that day' },
      { tone: 'ran', label: 'Ran agents, sent no cost' },
      { tone: '', label: 'No agent work' },
    ],
  };
}

const runsOf = (l: Line): number => [...l.runs.values()].reduce((s, r) => s + r.runs, 0);

/**
 * Used and reported each day, with the pace to the month's end; with
 * `machines`, what machines sent Tally beside them; with no gateway,
 * reported alone.
 */
export function chartOf(lines: readonly Line[], all: readonly string[], shown: readonly string[], gateway: boolean, now: boolean, machines = false): Chart {
  const used = all.map((d) => lines.reduce((s, l) => s + (l.used.get(d) ?? 0), 0));
  const mach = all.map((d) => lines.reduce((s, l) => s + (l.mach.get(d) ?? 0), 0));
  const rep = all.map((d) => lines.reduce((s, l) => s + (l.rep.get(d) ?? 0), 0));
  const pace = gateway && now ? used.slice(0, shown.length).reduce((s, v) => s + v, 0) / shown.length : 0;
  const top = Math.max(...(gateway ? used : []), ...(machines ? mach : []), ...rep, pace, 0.01);
  const pct = (v: number): number => Math.round((v / top) * 10000) / 100;
  const mark = gateway ? firstReport(lines, shown) : -1;
  const w = 100 / all.length;
  const worst = gateway ? shown.map((_, i) => ({ i, by: rep[i]! - used[i]! })).sort((a, b) => b.by - a.by)[0] : undefined;
  if (gateway && machines) {
    // A day the machines sent more than the gateway counted is a finding (ORC-4016).
    const past = shown.map((_, i) => ({ i, by: mach[i]! - used[i]! })).filter((x) => x.by >= 1).sort((a, b) => b.by - a.by)[0];
    return {
      label: 'Used, seen on machines, and reported by day',
      days: all.map((_, i) => (i < shown.length ? { used: pct(used[i]!), ...(mach[i]! > 0 ? { mach: pct(mach[i]!) } : {}), ...(rep[i]! > 0 ? { rep: pct(rep[i]!) } : {}) } : pace ? { pace: pct(pace) } : {})),
      start: dayName(all[0]!),
      end: dayName(all.at(-1)!),
      ...(now ? { today: Math.round(shown.length * w * 10) / 10 } : {}),
      legend: [
        { key: 'used', label: 'Used, gateway' },
        { key: 'mach', label: 'Seen on machines, Tally' },
        { key: 'seen', label: 'Reported to the hub' },
        ...(pace ? [{ key: 'pace' as const, label: 'At this pace' }] : []),
      ],
      finding: `Machines and the hub never add to the gateway's count. A day where the purple bar runs past the gray one is a finding.${past ? ` ${dayName(shown[past.i]!)} is one: machines sent ${whole(mach[past.i]!)}, the gateway counted ${whole(used[past.i]!)}.` : ''}`,
    };
  }
  return {
    label: gateway ? 'Used and reported by day' : 'Reported by day',
    days: all.map((_, i) =>
      i < shown.length ? { ...(gateway ? { used: pct(used[i]!) } : {}), ...(rep[i]! > 0 ? { rep: pct(rep[i]!) } : {}) } : pace ? { pace: pct(pace) } : {},
    ),
    start: dayName(all[0]!),
    end: dayName(all.at(-1)!),
    ...(mark > 0 ? { mark: { at: Math.round(mark * w * 10) / 10, label: `${dayName(shown[mark]!)}, first report` } } : {}),
    ...(now ? { today: Math.round(shown.length * w * 10) / 10 } : {}),
    legend: gateway
      ? [
          { key: 'used', label: 'Used, gateway' },
          { key: 'seen', label: 'Reported to the hub' },
          ...(pace ? [{ key: 'pace' as const, label: 'At this pace' }] : []),
        ]
      : [{ key: 'seen', label: 'Reported to the hub' }],
    ...(worst && worst.by >= 1 ? { finding: `${dayName(shown[worst.i]!)}: reports say ${whole(rep[worst.i]!)}, the gateway counted ${whole(used[worst.i]!)}. The two counts disagree.` } : {}),
  };
}
