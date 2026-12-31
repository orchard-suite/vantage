/**
 * The program read's text (VAN-0003): a card that holds every part inside
 * one size, and each part whole by `#part`. A part on the card is its
 * counts, its worst few rows, and the call that reads the rest; the card
 * gives up rows, never a part, until it fits.
 */
import { BUDGET } from '@vantage/mcp';
import { clip } from '../tracking/notices.ts';
import { freeWords, needsWords } from '../tracking/next.ts';
import type { ProfileField } from '../scopes/profile.ts';
import { fieldTitle } from '../scopes/profile.ts';
import { AGING_DAYS, CLOSING_DAYS, PART_ROWS, type ItemLine, type MilestoneLine, type Page, type ProgramFacts } from './facts.ts';
import type { Health, ProgramRow } from './rollup.ts';

/** The parts of a program, in the card's order; each is read whole at `program/<scope>#<part>`. */
export const PROGRAM_PARTS = ['outcome', 'next', 'roadmap', 'milestones', 'critical-path', 'waits', 'late', 'overruns', 'budgets', 'orphan', 'closing', 'unproven', 'asks', 'risks', 'requests', 'proposals', 'insights', 'standard', 'agents', 'programs', 'since'] as const;
export type ProgramPart = (typeof PROGRAM_PARTS)[number];

export interface ProgramView {
  readonly scope: { readonly id: string; readonly name: string; readonly kind: string; readonly steward: string | null };
  readonly profile: readonly ProfileField[];
  readonly facts: ProgramFacts;
  readonly health: Health;
  /** The scopes directly under it, or the programs it steers, each rolled up over its own tree, worst first. */
  readonly programs: readonly ProgramRow[];
  /** The scope steers the programs under it (VAN-3086): each row carries its load, last touch, and share. */
  readonly steered?: true;
  /** How much changed since the caller's bookmark, in a line. */
  readonly since: string;
  readonly link: string;
}

/** The longest line the card carries. */
const LINE = 200;
const one = (s: string): string => clip(s, LINE);
const plural = (n: number, w: string, many = `${w}s`): string => `${n} ${n === 1 ? w : many}`;
const itemRow = (r: ItemLine): string => one(`- ${r.key} ${r.title} (${r.state})${r.note ? `: ${r.note}` : ''}`);
/** A row of what waits on people: its question is said whole, so it is held to no row length of its own. */
const askRow = (r: ItemLine): string => `- ${r.key} ${clip(r.title, LINE)} (${r.state})${r.note ? `: ${r.note}` : ''}`;
const msRow = (m: MilestoneLine): string => one(`- ${m.key} ${m.title}: ${m.status}${m.date ? `, due ${m.date}` : ', no date'}${m.p85 ? `, forecast 50% by ${m.p50}, 85% by ${m.p85}${m.held ? `; ${m.held}` : ''}` : ', no forecast'}`);
const pathRow = (m: MilestoneLine): string => one(`- to ${m.key}: ${m.path.length ? m.path.map((s) => `${s.key} (slack ${s.slack}d)`).join(' > ') : 'no chain of waits; nothing sets its date'}`);

interface Section {
  readonly part: ProgramPart;
  readonly title: string;
  /** Its counts, in a line. */
  readonly head: string;
  /** Its rows, worst first. */
  readonly rows: readonly string[];
  /** How many rows there are in all. */
  readonly total: number;
  /** The call that reads past the part's own page, when it has one. */
  readonly deeper?: string;
}

const pageHead = <T,>(p: Page<T>, what: string, many?: string): string => (p.total ? plural(p.total, what, many) : 'none');

/** The lineup's answer, then the open work no initiative reaches, so a reader that asks what is next sees all the program holds (VAN-5041). */
function nextSection(f: ProgramFacts, goal: ProgramFacts['goal']): Section {
  const free = f.next.reduce((n, x) => n + x.free.length + x.freeMore, 0);
  const streams = f.next.length ? `${plural(f.next.length, 'epic')}${f.next.some((x) => !x.running) ? ', none running yet: the first that may start' : ' running'}, ${plural(free, 'item')} free to start` : 'nothing on the roadmap may start now';
  const loose = f.stray.total ? `${plural(f.stray.total, 'open item')} off the roadmap, which no epic reaches: sort each under an epic, or close it` : '';
  const rows = [
    ...f.next.flatMap((x) => [
      one(`- ${x.stream}: ${freeWords(x.free.length + x.freeMore)}${needsWords(x)}`),
      ...x.free.map((y) => one(`  - free ${y.key} ${y.title} (${y.state})${y.note ? `, ${y.note}` : ''}`)),
      ...(x.freeMore ? [one(`  - and ${x.freeMore} more free${x.top ? `: ${x.top}#frontier names each` : ''}`)] : []),
      ...x.skipped.map((y) => one(`  - skipped ${y.key} ${y.title}: ${y.note ?? ''}`)),
    ]),
    ...(goal ? [one(`- next item to hand out: ${goal.key} ${goal.title}${goal.first.key === goal.key ? ` (${goal.first.state})` : `, the whole epic, which begins with ${goal.first.key} ${goal.first.title} (${goal.first.state})${goal.start?.behind ? `; ${plural(goal.start.behind, 'item')} in ${plural(goal.start.holds, 'other epic')} ${goal.start.behind === 1 ? 'waits' : 'wait'} on it` : ''}`}`)] : []),
    ...f.stray.rows.map((r) => one(`- off the roadmap: ${r.key} ${r.title} (${r.state})${r.note ? `, ${r.note}` : ''}`)),
  ];
  return { part: 'next', title: 'Free to start, by running epic (the lineup)', head: [streams, ...(goal ? [`the next item to hand out is ${goal.key} ${goal.title}`] : []), ...(loose ? [loose] : [])].join('; '), rows, total: f.next.length + (goal ? 1 : 0) + f.stray.total, deeper: 'guide#the-one-order' };
}

function sections(v: ProgramView): Section[] {
  const f = v.facts;
  const id = v.scope.id;
  const atRisk = f.milestones.rows.filter((m) => m.atRisk).length;
  const minSlack = (m: MilestoneLine): number => Math.min(...m.path.map((s) => s.slack), Number.POSITIVE_INFINITY);
  const paths = f.milestones.rows.filter((m) => m.path.length).sort((a, b) => minSlack(a) - minSlack(b));
  const roadTotal = f.roadmap.reduce((s, h) => s + h.total, 0);
  const late = [...f.overdue.rows, ...f.aging.rows];
  // An item the initiatives already list as the first that may start is not said twice.
  const goal = f.goal && !f.next.some((x) => x.stream.startsWith(`${f.goal!.key} `)) ? f.goal : undefined;
  const spend = f.agents.spend.map((s) => `${s.amount.toFixed(2)} ${s.currency} over ${plural(s.runs, 'run')}`).join(', ');
  const out: Section[] = [
    { part: 'outcome', title: 'Epic and owner', head: `Owner: ${v.scope.steward ?? 'no steward named'}; ${v.health.grade}${v.health.why.length ? ` (${v.health.why.slice(0, 3).join(', ')})` : ''}`, rows: v.profile.map((x) => one(`- ${fieldTitle(x.field)}: ${x.value}${x.from ? ` (from ${x.from})` : ''}`)), total: v.profile.length, deeper: `vantage_read scopes/${id}` },
    nextSection(f, goal),
    { part: 'roadmap', title: 'Roadmap by horizon', head: roadTotal ? f.roadmap.map((h) => `${h.horizon}: ${Object.entries(h.states).map(([s, n]) => `${n} ${s}`).join(', ')}`).join('; ') : 'none; a roadmap is a kind built on roadmap-item (guide#roadmaps)', rows: f.roadmap.flatMap((h) => h.open.map((r) => one(`- ${h.horizon}: ${r.key} ${r.title} (${r.state})`))), total: f.roadmap.reduce((s, h) => s + h.open.length, 0) },
    { part: 'milestones', title: 'Milestones', head: f.milestones.total ? `${plural(f.milestones.total, 'open milestone')}, ${atRisk} at risk` : 'none', rows: f.milestones.rows.map(msRow), total: f.milestones.total, deeper: 'vantage_read <KEY>#forecast' },
    { part: 'critical-path', title: 'Critical path and slack', head: paths.length ? `${plural(paths.length, 'milestone')} with a chain; the least slack is ${minSlack(paths[0]!)} days, to ${paths[0]!.key}` : 'none; a path runs to a milestone through waits-on links', rows: paths.map(pathRow), total: paths.length, deeper: 'vantage_read <KEY>#forecast' },
    { part: 'waits', title: 'Chains held by an open wait', head: pageHead(f.waits, 'item'), rows: f.waits.rows.map(itemRow), total: f.waits.total, deeper: 'vantage_read <KEY>#links' },
    { part: 'late', title: 'Overdue and aging', head: f.overdue.total || f.aging.total ? `${f.overdue.total} overdue, ${f.aging.total} aging (in progress with no move for ${AGING_DAYS} days or more)` : 'none', rows: late.map(itemRow), total: f.overdue.total + f.aging.total, deeper: 'vantage_read <KEY>#history' },
    { part: 'overruns', title: 'Open work past one run', head: f.overruns.total ? `${plural(f.overruns.total, 'item')} still open after more than one run; a size promises one sitting, so split it or resize it` : 'none', rows: f.overruns.rows.map(itemRow), total: f.overruns.total, deeper: 'vantage_read <KEY>#runs' },
    { part: 'budgets', title: 'Epics past their budget', head: f.budgets.total ? `${plural(f.budgets.total, 'epic')} spent past its budget or forecast to pass it, at its pace to its forecast finish` : 'none', rows: f.budgets.rows.map(itemRow), total: f.budgets.total, deeper: 'vantage_read budgets' },
    { part: 'orphan', title: 'Orphans', head: f.orphan.total ? `${plural(f.orphan.total, 'item')} whose commits all shipped, and nothing says whose turn it is, so nothing will move them` : 'none', rows: f.orphan.rows.map(itemRow), total: f.orphan.total, deeper: 'vantage_read <KEY>' },
    { part: 'closing', title: 'Closing lag', head: f.closing.length ? `from the release that carried an item's last commit to its done move, over ${CLOSING_DAYS} days: ${f.closing.map((c) => `${c.kind} ${c.median} days in the middle`).join(', ')}` : `nothing released closed in ${CLOSING_DAYS} days`, rows: f.closing.map((c) => one(`- ${c.kind}: ${plural(c.items, 'item')}, ${c.median} days in the middle, ${c.worst} at most`)), total: f.closing.length, deeper: `vantage_read program/${id}#orphan` },
    { part: 'unproven', title: 'Done, awaiting proof', head: f.unproven.total ? `${plural(f.unproven.total, 'item')} done on someone's word whose named proof has not certified them; check the proof, or unlink what will never come` : 'none', rows: f.unproven.rows.map(itemRow), total: f.unproven.total, deeper: 'vantage_read <KEY>' },
    { part: 'asks', title: 'Questions and reviews waiting on people', head: pageHead(f.asks, 'item'), rows: f.asks.rows.map(askRow), total: f.asks.total, deeper: 'vantage_read <KEY>#history' },
    { part: 'risks', title: 'Open risks by exposure', head: pageHead(f.risks, 'open risk'), rows: f.risks.rows.map((r) => one(`- ${r.key} ${r.title} (${r.state})${r.exposure !== undefined ? `, exposure ${r.exposure}` : ', not rated'}${r.trigger ? `, look again ${r.trigger}` : ''}${r.threatens.length ? `, threatens ${r.threatens.join(', ')}` : ''}`)), total: f.risks.total, deeper: 'vantage_read <KEY>' },
    { part: 'requests', title: 'Requests not triaged', head: pageHead(f.requests, 'request'), rows: f.requests.rows.map((r) => one(`- ${r.key} ${r.title} (${r.state}), asked ${r.asked}`)), total: f.requests.total, deeper: 'vantage_read <KEY>' },
    { part: 'proposals', title: 'Proposals waiting', head: pageHead(f.proposals, 'proposal'), rows: f.proposals.rows.map(itemRow), total: f.proposals.total, deeper: 'vantage_read <KEY>#diff' },
    { part: 'insights', title: 'Open insights', head: pageHead(f.insights, 'open insight'), rows: f.insights.rows.map((r) => one(`- ${r.key} ${r.title}: ${r.severity}, ${r.detector}, raised ${r.raised}`)), total: f.insights.total, deeper: 'vantage_read <KEY>' },
    { part: 'standard', title: "Departures from the scope's standard", head: f.departures.total ? plural(f.departures.total, 'departure') : 'none', rows: f.departures.rows.map((d) => one(`- ${d.address}: ${d.line}`)), total: f.departures.total, deeper: `vantage_outline standard/${id}` },
    { part: 'agents', title: 'Agent load and spend', head: `${plural(f.agents.load.length, 'agent')} working now, ${plural(f.agents.delegated, 'item')} delegated to agents; spend in 30 days: ${spend || 'none recorded'}`, rows: f.agents.load.map((a) => one(`- ${a.agent}: ${a.items.join(', ')}`)), total: f.agents.load.length, deeper: 'vantage_outline delegations' },
  ];
  const quiet = v.programs.filter((r) => r.steer?.quiet).length;
  const programRow = (r: ProgramRow): string => one(`- ${r.scope} ${r.name}: ${r.health.grade}${r.steer ? `; ${r.steer.text}` : r.health.why.length ? ` (${r.health.why.slice(0, 3).join(', ')})` : ''}; vantage_outline program/${r.scope}`);
  if (v.programs.length) out.push({ part: 'programs', title: 'Programs under it, worst first', head: `${plural(v.programs.length, 'scope')}${v.steered ? `, steered${quiet ? `; ${quiet} quiet` : ''}` : ''}`, rows: v.programs.map(programRow), total: v.programs.length, ...(v.steered ? { deeper: 'vantage_read steering' } : {}) });
  return out;
}

function header(v: ProgramView): string {
  return ['---', `program: ${v.scope.id}`, `name: ${v.scope.name}`, `kind: ${v.scope.kind}`, `steward: ${v.scope.steward ?? 'none'}`, `health: ${v.health.grade}`, `link: ${v.link}`, '---', '', `Since: ${v.since} more: vantage_read program/${v.scope.id}#since (it moves your bookmark)`, `Runs: every agent session on its items, day by day. more: vantage_read runs/${v.scope.id}`].join('\n');
}

/** A section on the card: its counts, `k` rows, and where the rest are read. */
function onCard(s: Section, id: string, k: number): string {
  const shown = s.rows.slice(0, k);
  return [`## ${s.title}`, `${s.head}.${s.total ? ` more: vantage_read program/${id}#${s.part}` : ''}`, ...shown].join('\n');
}

/** The card: every part, each with as many rows as fit inside the budget. `finish` links what the card names (VAN-0005), and the budget holds what it gives back. */
export function programCard(v: ProgramView, budget: number = BUDGET.programChars, finish: (text: string) => string = (t) => t): string {
  const all = sections(v);
  let text = '';
  for (let k = 3; k >= 0; k--) {
    text = finish([header(v), ...all.map((s) => onCard(s, v.scope.id, s.part === 'programs' ? k + 2 : k))].join('\n\n'));
    if (text.length <= budget) return text;
  }
  // Only a scope with a great many programs under it reaches here: the card stops at a line, and its parts still read whole.
  const lines = text.split('\n');
  let used = 0;
  const kept: string[] = [];
  for (const l of lines) {
    if (used + l.length + 1 > budget - 120) break;
    kept.push(l);
    used += l.length + 1;
  }
  return `${kept.join('\n')}\n--- stopped at the size limit. more: vantage_read program/${v.scope.id}#programs ---`;
}

/** One part whole: every row the hub gathered, its total, and where to read past it. */
export function programPart(v: ProgramView, part: ProgramPart, finish: (text: string) => string = (t) => t): string {
  const s = sections(v).find((x) => x.part === part);
  if (!s) return `program/${v.scope.id}#${part}: none; ${v.scope.id} has no scopes under it`;
  const past = s.total > s.rows.length ? `${s.total - s.rows.length} more not shown (a part reads at most ${PART_ROWS} per list).` : '';
  return finish([`program/${v.scope.id}#${part}: ${s.title}`, `${s.head}.`, ...s.rows, ...(past ? [past] : []), ...(s.deeper ? [`more: ${s.deeper}`] : [])].join('\n'));
}
