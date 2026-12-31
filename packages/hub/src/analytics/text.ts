/**
 * Analytics as text (VAN-3081, VAN-0002): `analytics/<zoom>` answers a
 * week of the counted facts, its totals against the week before, each day,
 * time to ship by size, and the first rows of each breakdown, and names
 * the calls that read a breakdown whole, the weeks beside it, and the
 * reader's own. A person's commits show in their row only to those who may
 * read numbers about them (VAN-3098, VAN-3094). The Analytics tab draws the
 * same answer.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { dayText } from '../day.ts';
import { tookText } from '../tracking/runs-text.ts';
import { TABLES } from './tables.ts';
import { analyticsOf, lensOf, lensPart, zoomOf, BREAKDOWN_ROWS, PART_ROWS, type AnalyticsAnswer, type Breakdown, type Counts, type Row } from './read.ts';
import { NOTHING, totalOf, type Cost, type Split } from './spend.ts';
import { loadText } from '../people/load.ts';
import type { Counted, SearchLine } from '../searches/read.ts';

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Where the hub draws a zoom's analytics. */
export const analyticsLink = (ctx: Pick<AppContext, 'config'>, id: string, part?: string): string => `${ctx.config.PUBLIC_URL}/analytics/${encodeURIComponent(id)}${part ? `?p=${encodeURIComponent(part)}` : ''}`;

const took = (ms: number | null): string => (ms === null ? 'none' : tookText(ms));
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const change = (now: number, then: number): string => (now === then ? 'same as' : now > then ? `+${now - then} on` : `${now - then} on`);

/** The totals in one line each. */
function totalsText(t: Counts, b: Counts): string[] {
  return [
    `- runs: ${t.runs} (${change(t.runs, b.runs)} the week before); items worked: ${t.worked}`,
    `- items shipped: ${t.shipped} (${change(t.shipped, b.shipped)} the week before); claim to shipped: median ${took(t.ship50)}, 85% within ${took(t.ship85)}`,
    `- releases: ${t.releases}; items that came back after shipping: ${t.cameBack}`,
    `- asks answered: ${t.asks}; approvals decided: ${t.approvals}; ${t.asks + t.approvals ? `median wait ${took(t.wait50)}, ${took(t.waited)} in all` : 'no waits'}`,
    `- commits on default branches: ${t.commits} (${change(t.commits, b.commits)} the week before); context, never a target`,
  ];
}

function rowText(r: Row): string {
  return `- ${r.name}${r.machine ? ` on ${r.machine}` : ''}: ${plural(r.runs, 'run')}, ${r.shipped} shipped${r.ship50 !== null ? ` (median ${took(r.ship50)})` : ''}, ${r.cameBack} came back, ${r.asks + r.approvals ? `${plural(r.asks + r.approvals, 'wait')} (${took(r.waited)} in all)` : 'no waits'}${r.commits ? `, ${plural(r.commits, 'commit')}` : ''}`;
}

const TITLES: Readonly<Record<Breakdown, string>> = { agents: 'By agent', people: 'By person', scopes: 'By scope', workspaces: 'By space' };

/** What a reader who sees not everyone's numbers by person is told, under each table by person (VAN-3094). */
export const reachNote = (a: Pick<AnalyticsAnswer, 'reach' | 'zoom'>): string | undefined =>
  a.reach.everyone ? undefined : `Numbers by person here are yours, your reports', and everyone's in ${a.reach.workspaces.length} of ${a.zoom.workspaces.length} spaces where you hold an analytics grant; the space's owner or a scope's steward gives one (guide#analytics).`;

function breakdownText(a: AnalyticsAnswer, b: Breakdown, address: string): string[] {
  const rows = a[b];
  const all = a.sizes[b];
  const note = b === 'people' ? reachNote(a) : undefined;
  const out = [`## ${TITLES[b]} (${all})`, '', ...(note ? [note, ''] : []), ...(rows.length ? rows.map(rowText) : ['None.'])];
  if (all > rows.length) out.push(a.lens.part === b ? `${all - rows.length} more past the first ${PART_ROWS}; read a narrower zoom` : `${all - rows.length} more. more: vantage_read ${address}#${lensPart(a.lens, { part: b })}`);
  return out;
}

/** Who owns open work in the zoom now, the heaviest first (VAN-3088): a fact to read, never a finding. */
function loadSection(a: AnalyticsAnswer, address: string): string[] {
  const all = a.sizes.load;
  const note = reachNote(a);
  const out = [`## Load, open now (${all})`, '', ...(note ? [note, ''] : []), ...(a.load.length ? a.load.map((l) => `- ${l.name}: ${loadText(l)}${l.over ? '; over' : ''}`) : ['Nobody owns open work here.'])];
  if (all > a.load.length) out.push(a.lens.part === 'load' ? `${all - a.load.length} more past the first ${PART_ROWS}; read a narrower zoom` : `${all - a.load.length} more. more: vantage_read ${address}#${lensPart(a.lens, { part: 'load' })}`);
  return out;
}

/** What a list of searches says on the reader's own lens. */
export const NO_ASKER = 'A search is counted with no name on it, so your own cannot be told apart.';

/** The words searched for this week, or only those that found nothing (VAN-3127). */
function searchSection(a: AnalyticsAnswer, c: Counted, address: string): string[] {
  const all = a.sizes[c];
  const rows = a[c];
  const line = (r: SearchLine): string => `- ${r.pattern ? 'pattern ' : ''}${JSON.stringify(r.words)}: ${plural(c === 'misses' ? r.misses : r.searches, 'time')} on ${plural(r.days, 'day')}, last ${dayText(r.last)}${c === 'searches' && r.misses ? `; ${r.misses} found nothing` : ''}`;
  const out = [`## ${c === 'misses' ? 'Misses, searches that found nothing' : 'Searches'} (${all})`, '', ...(rows.length ? rows.map(line) : [a.lens.mine ? NO_ASKER : 'None.'])];
  if (all > rows.length) out.push(a.lens.part === c ? `${all - rows.length} more past the first ${PART_ROWS}; read a narrower zoom` : `${all - rows.length} more. more: vantage_read ${address}#${lensPart(a.lens, { part: c })}`);
  return out;
}

const usd = (n: number): string => `$${n.toFixed(2)}`;
const splitText = (s: Split): string => `${usd(s.building)} building, ${usd(s.talking)} talking${s.unreported > 0 ? `, ${usd(s.unreported)} not reported by an agent` : ''}`;

/** What AI cost, building beside talking, in US dollars. */
function costText(c: Cost): string[] {
  const before = c.weeks.at(-2)!;
  const people = c.people.slice(0, BREAKDOWN_ROWS);
  const spaces = c.spaces.slice(0, BREAKDOWN_ROWS);
  return [
    '## What AI cost',
    '',
    `- this week: ${splitText(c)}; the week before: ${splitText(before)}`,
    ...(c.counted === undefined ? [] : [`- counted over the ${plural(c.counted, 'space')} where you may read numbers about people`]),
    ...(c.talks ? [] : ['- talking counts on the person who chats, never on a space, so only estate and your own hold it']),
    ...(c.month ? [`- this month's builder limit: ${usd(c.month.used)} of ${usd(c.month.limit)} used`] : []),
    ...(c.daily === undefined ? [] : [`- your limit for talking: ${usd(c.daily)} a day`]),
    `- by day: ${c.days.map((d) => `${dayText(d.day)} ${usd(totalOf(d))}`).join(', ')}`,
    ...people.map((x) => `- ${x.name}: ${splitText(x)}`),
    ...(c.people.length > people.length ? [`- ${c.people.length - people.length} more people: ${splitText(rest(c.people))}`] : []),
    ...spaces.map((x) => `- building in ${x.name ?? 'no space'}: ${usd(x.usd)}`),
    ...(c.spaces.length > spaces.length ? [`- building in ${c.spaces.length - spaces.length} more spaces: ${usd(c.spaces.slice(BREAKDOWN_ROWS).reduce((n, x) => n + x.usd, 0))}`] : []),
  ];
}

const rest = (rows: readonly Split[]): Split => rows.slice(BREAKDOWN_ROWS).reduce((a, b) => ({ building: a.building + b.building, talking: a.talking + b.talking, unreported: a.unreported + b.unreported }), NOTHING);

/** A week of a zoom's facts as text, or one breakdown of it read whole. */
export function analyticsText(a: AnalyticsAnswer): string {
  const address = `analytics/${a.zoom.id}`;
  const whose = a.lens.mine ? 'your own runs and agents' : 'everyone';
  const head = [
    `${address}#${lensPart(a.lens)}: ${a.zoom.name}, ${whose}, the week from ${dayText(a.lens.week)} to ${dayText(addDays(a.lens.week, 6))}; counted over ${plural(a.zoom.workspaces.length, 'space')} you may open`,
    `earlier: vantage_read ${address}#${lensPart(a.lens, { week: addDays(a.lens.week, -7), part: null })}; later: vantage_read ${address}#${lensPart(a.lens, { week: addDays(a.lens.week, 7), part: null })}; ${a.lens.mine ? 'everyone' : 'yours'}: vantage_read ${address}#${lensPart(a.lens, { mine: !a.lens.mine, part: null })}`,
  ];
  if (a.lens.part === 'load') return [...head, '', ...loadSection(a, address)].join('\n');
  if (a.lens.part === 'searches' || a.lens.part === 'misses') return [...head, '', ...searchSection(a, a.lens.part, address)].join('\n');
  if (a.lens.part) return [...head, '', ...breakdownText(a, a.lens.part, address)].join('\n');
  return [
    ...head,
    '',
    '## Totals',
    '',
    ...totalsText(a.totals, a.before),
    '',
    ...(a.cost ? [...costText(a.cost), ''] : []),
    '## By day',
    '',
    ...a.byDay.map((d) => `- ${dayText(d.day)}: ${plural(d.runs, 'run')}, ${d.shipped} shipped, ${plural(d.releases, 'release')}, ${d.cameBack} came back, ${plural(d.commits, 'commit')}`),
    '',
    '## Claim to shipped, by size, under each kind',
    '',
    ...(a.bySize.length ? a.bySize.flatMap((k) => [`- ${k.name} (${k.address})`, ...k.sizes.map((s) => `  - ${s.size}: ${plural(s.n, 'item')}, median ${took(s.p50)}, 85% within ${took(s.p85)}`)]) : ['Nothing shipped.']),
    '',
    ...(['agents', 'people', 'scopes', 'workspaces'] as const).flatMap((b) => [...breakdownText(a, b, address), '']),
    ...loadSection(a, address),
    '',
    ...searchSection(a, 'searches', address),
    '',
    ...searchSection(a, 'misses', address),
    '',
    `The same facts as tables for Orrery datasets: ${TABLES.map((t) => t.id).join(', ')}; GET /api/v1/analytics/tables (guide#analytics).`,
  ].join('\n');
}

/** `analytics/<zoom>` with its part. */
export async function analyticsThing(ctx: AppContext, p: Principal, id: string, part: string | undefined): Promise<string> {
  if (!id) throw badRequest('analytics/<scope> reads a week of counted facts; name a scope id, a space slug, ~ for your spaces, or estate (Platform admins and org readers)');
  return analyticsText(await analyticsOf(ctx, p, await zoomOf(ctx, p, id), lensOf(part)));
}
