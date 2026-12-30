/**
 * What AI cost, as Analytics draws it: the week's total, building beside
 * talking and what no agent reported each day and over twelve weeks, and
 * the week by person and by space. Rows are whole dollars that add up to the total above them.
 */
import { dayName, whole, wholes } from './money-days.ts';
import { monthName } from './builder-limits.ts';
import { nameOf } from './people.ts';
import { NOTHING, totalOf as sum, type Cost, type Split } from '../analytics/spend.ts';
import { BREAKDOWN_ROWS } from '../analytics/read.ts';

/** A column or a bar's parts, as percents of the most its chart shows. */
export interface CostParts {
  readonly building: number;
  readonly talking: number;
  readonly unreported: number;
  /** What it says when pointed at: `Mon: building $142, talking $57`. */
  readonly title: string;
}

export interface CostChart {
  readonly title: string;
  readonly ticks: readonly { readonly at: number; readonly label: string }[];
  /** A column's label, or none where the axis would crowd. */
  readonly cols: readonly (CostParts & { readonly label?: string })[];
}

export interface CostBars {
  readonly title: string;
  readonly rows: readonly (CostParts & { readonly name: string; readonly total: string })[];
}

export interface CostModel {
  readonly big: string;
  readonly line: string;
  /** Whether talking can stand here, so its color needs naming. */
  readonly talks: boolean;
  /** Whether any of it was not reported, so its stripes need naming. */
  readonly blank: boolean;
  readonly charts: readonly CostChart[];
  readonly bars: readonly CostBars[];
  readonly foot?: string;
}

const pct = (n: number, most: number): number => Math.round((n / most) * 1000) / 10;

/** The next round number at or over `n`, whose half is as round. */
function roundUp(n: number): number {
  const ten = 10 ** Math.floor(Math.log10(Math.max(n, 2)));
  return Math.max(2, [1, 2, 3, 4, 5, 6, 8, 10].map((x) => x * ten).find((x) => x >= n) ?? n);
}

const partsOf = (s: Split, most: number): Split => ({ building: pct(s.building, most), talking: pct(s.talking, most), unreported: pct(s.unreported, most) });

function chart(title: string, talks: boolean, cols: readonly (Split & { readonly name: string; readonly label?: string })[]): CostChart {
  const top = roundUp(Math.max(...cols.map(sum)));
  return {
    title,
    ticks: [0, top / 2, top].map((v) => ({ at: pct(v, top), label: whole(v) })),
    cols: cols.map((c) => ({ ...(c.label ? { label: c.label } : {}), ...partsOf(c, top), title: said(c.name, c, talks) })),
  };
}

const said = (name: string, s: Split, talks: boolean): string => (talks ? `${name}: building ${whole(s.building)}, talking ${whole(s.talking)}${s.unreported > 0 ? `, not reported ${whole(s.unreported)}` : ''}` : `${name}: ${whole(s.building)} building`);

type Of = Split & { readonly name: string };

/** The rows a breakdown shows, those past its most as one, in whole dollars that add up to `to`. */
function rowsOf(noun: string, rows: readonly Of[], to: number): (Of & { readonly dollars: number })[] {
  const cut = rows.length > BREAKDOWN_ROWS + 1 ? BREAKDOWN_ROWS : rows.length;
  const rest = rows.slice(cut);
  const shown = [...rows.slice(0, cut), ...(rest.length ? [{ name: `${rest.length} more ${noun}`, building: rest.reduce((n, r) => n + r.building, 0), talking: rest.reduce((n, r) => n + r.talking, 0), unreported: rest.reduce((n, r) => n + r.unreported, 0) }] : [])];
  const dollars = wholes(shown.map(sum), to);
  return shown.map((r, i) => ({ ...r, dollars: dollars[i]! }));
}

function bars(title: string, rows: readonly (Of & { readonly dollars: number })[], say: (r: Of) => string): CostBars {
  const most = Math.max(...rows.map(sum));
  return { title, rows: rows.map((r) => ({ name: r.name, ...partsOf(r, most), total: whole(r.dollars), title: say(r) })) };
}

/** What a reader reads first, under the total. */
function lineOf(c: Cost, mine: boolean, building: number, talking: number, unreported: number): string {
  const before = `The week before: ${whole(sum(c.weeks.at(-2)!))}.`;
  if (!sum(c)) return `Nothing was spent this week. ${before}`;
  if (!c.talks) return `All of it was building. ${before}${c.month ? ` ${whole(c.month.used)} of this space's ${whole(c.month.limit)} for ${monthName(new Date())} is used.` : ''}`;
  const split = unreported > 0 ? `${whole(building)} was building, ${whole(talking)} was talking, and ${whole(unreported)} was not reported by an agent.` : `${whole(building)} was building and ${whole(talking)} was talking.`;
  if (!mine || c.daily === undefined || !c.talking) return `${split} ${before}`;
  return `${split} Your busiest day of talking was ${whole(Math.max(...c.days.map((d) => d.talking)))}, and your limit is ${whole(c.daily)} a day.`;
}

/** The box, for a zoom that is one space or many, and the reader's own spend or everyone's. */
export function costModel(c: Cost, of: { readonly one: boolean; readonly mine: boolean }): CostModel {
  const [building, talking, unreported] = wholes([c.building, c.talking, c.unreported]) as [number, number, number];
  const people = rowsOf('people', c.people.map((r) => ({ ...r, name: nameOf(r.name) })), building + talking + unreported);
  const spaces = [...rowsOf('spaces', c.spaces.map((s) => ({ name: s.name ?? 'In no space', ...NOTHING, building: s.usd })), building), ...(c.talking ? [{ ...NOTHING, name: 'Talking', talking: c.talking, dollars: talking }] : []), ...(c.unreported ? [{ ...NOTHING, name: 'Not reported', unreported: c.unreported, dollars: unreported }] : [])];
  const some = sum(c) > 0;
  const foot = [
    ...(c.talks ? (of.mine ? [] : ['A chat belongs to a person, not to a space, so talking has a line of its own under By space.', ...(c.unreported ? ['Not reported is what the AI gateway counted that no agent said the use of.'] : [])]) : of.mine ? [] : ['Sprout chats count for the person who chats, so they are not here.']),
    ...(c.counted === undefined ? [] : [`This counts the ${c.counted === 1 ? 'one space' : `${c.counted} spaces`} here whose numbers about people you may see.`]),
  ].join(' ');
  return {
    big: whole(sum(c)),
    line: lineOf(c, of.mine, building, talking, unreported),
    talks: c.talks,
    blank: c.weeks.some((w) => w.unreported > 0),
    charts: [
      chart(c.talks ? 'Each day' : 'Building each day', c.talks, c.days.map((d) => {
        const name = new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
        return { ...d, name, label: name };
      })),
      chart('The last 12 weeks', c.talks, c.weeks.map((w, i) => ({ ...w, name: `Week of ${dayName(w.week)}`, ...((c.weeks.length - 1 - i) % 2 ? {} : { label: dayName(w.week) }) }))),
    ],
    bars: some ? [...(of.mine ? [] : [bars('By person', people, (r) => said(r.name, r, c.talks))]), ...(of.one ? [] : [bars('By space', spaces, (r) => `${r.name}: ${whole(sum(r))}${r.building ? ' building' : ''}`)])] : [],
    ...(foot && some ? { foot } : {}),
  };
}
