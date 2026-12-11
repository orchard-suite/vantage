/**
 * Utilization as text (VAN-3097, VAN-0002): `utilization/<zoom>` answers a
 * month (or `#week:YYYY-MM-DD`) of hours from the time system over
 * capacity, its totals, each week, and the first rows by program and by
 * person, beside the items shipped in the same window, and names the calls
 * that read a breakdown whole and the windows beside it. The Analytics tab
 * draws the same answer under its week.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { dayText } from '../day.ts';
import { zoomOf } from '../analytics/read.ts';
import { reachNote } from '../analytics/text.ts';
import { besideWindow, utilizationOf, windowOf, windowPart, TIME_PART_ROWS, type TimeAnswer, type TimePart, type Use } from './utilization.ts';

const DAY_MS = 86_400_000;
const lastDay = (to: string): string => new Date(Date.parse(`${to}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
const pct = (u: number | null): string => (u === null ? 'no capacity' : `${Math.round(u * 100)}%`);
const h = (n: number): string => `${n} h`;

/** Hours against capacity in a few words: "150 h of 168 h (89%), 160 h planned". */
export const useText = (u: Use): string => `${h(u.hours)} of ${h(u.capacity)} (${pct(u.utilization)})${u.planned ? `, ${h(u.planned)} planned` : ''}`;

function more(a: TimeAnswer, b: TimePart, address: string): string[] {
  const all = a.sizes[b];
  const shown = a[b].length;
  if (all <= shown) return [];
  return [a.window.part === b ? `${all - shown} more past the first ${TIME_PART_ROWS}; read a narrower zoom` : `${all - shown} more. more: vantage_read ${address}#${windowPart(a.window, { part: b })}`];
}

const programs = (a: TimeAnswer, address: string): string[] => [
  `## By program (${a.sizes.programs})`,
  '',
  ...(a.programs.length ? a.programs.map((x) => `- ${x.name}: ${h(x.hours)} by ${x.people} ${x.people === 1 ? 'person' : 'people'}, ${pct(x.utilization)} of their capacity${x.planned ? `, ${h(x.planned)} planned` : ''}`) : ['No hours.']),
  ...more(a, 'programs', address),
];

function people(a: TimeAnswer, address: string): string[] {
  const note = reachNote(a);
  return [`## By person (${a.sizes.people})`, '', ...(note ? [note, ''] : []), ...(a.people.length ? a.people.map((x) => `- ${x.name}: ${useText(x)}`) : ['None you may see.']), ...more(a, 'people', address)];
}

/** A window of a zoom's hours as text, or one breakdown of it read whole. */
export function utilizationText(a: TimeAnswer): string {
  const address = `utilization/${a.zoom.id}`;
  const w = a.window;
  const head = [
    `${address}#${windowPart(w)}: ${a.zoom.name}, ${w.kind === 'week' ? 'the week' : 'the month'} from ${dayText(w.from)} to ${dayText(lastDay(w.to))}; hours from ${a.sources.length ? a.sources.map((s) => `${s.system}, read ${dayText(s.readAt.toISOString().slice(0, 10))}`).join('; ') : 'no time system yet (guide#analytics)'}`,
    `earlier: vantage_read ${address}#${windowPart(w, { from: besideWindow(w, -1), part: null })}; later: vantage_read ${address}#${windowPart(w, { from: besideWindow(w, 1), part: null })}; ${w.kind === 'week' ? `the month: vantage_read ${address}#month:${w.from.slice(0, 7)}` : `a week: vantage_read ${address}#week:${w.from}`}`,
  ];
  if (w.part === 'people') return [...head, '', ...people(a, address)].join('\n');
  if (w.part === 'programs') return [...head, '', ...programs(a, address)].join('\n');
  return [
    ...head,
    '',
    '## Totals',
    '',
    `- hours charged: ${useText(a.totals)}, by ${a.totals.people} ${a.totals.people === 1 ? 'person' : 'people'}`,
    `- items shipped in the window: ${a.shipped}`,
    ...(a.unplaced ? [`- ${h(a.unplaced)} on charge lines no program lists in its charge_lines (guide#analytics)`] : []),
    '',
    '## By week',
    '',
    ...a.weeks.map((x) => `- week of ${dayText(x.from)}: ${useText(x)}`),
    '',
    ...programs(a, address),
    '',
    ...people(a, address),
  ].join('\n');
}

/** `utilization/<zoom>` with its part. */
export async function utilizationThing(ctx: AppContext, p: Principal, id: string, part: string | undefined): Promise<string> {
  if (!id) throw badRequest('utilization/<scope> reads hours over capacity; name a scope id, a workspace slug, ~ for your workspaces, or estate (Platform admins and org readers)');
  return utilizationText(await utilizationOf(ctx, p, await zoomOf(ctx, p, id), windowOf(part)));
}
