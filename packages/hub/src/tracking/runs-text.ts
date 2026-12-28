/**
 * Runs as text (VAN-3074, VAN-0002): `runs/<scope>` lists a window's runs,
 * newest first, a page at a time, and names the call that reads on;
 * `runs/~` does so over every workspace the caller may open and
 * `runs/estate` over the estate (VAN-3081), and `#mine` keeps the
 * caller's own runs;
 * `runs/<run>` answers one run whole, and `runs/<run>#events@<position>`
 * reads its events on. The Runs tab draws the same answers.
 * `runs/<run>#left` says what is left of the work the run was handed (VAN-3131),
 * and `runs/this` is the reader's own run, so a session reads what is
 * left before it replies without knowing what its run is called.
 */
import type { AppContext } from '../context.ts';
import { runOf, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { clockOf, dayText } from '../day.ts';
import { eventWhat } from './event-text.ts';
import { leftOf, type Left, type LeftItem } from './left.ts';
import { tookText } from './took.ts';
import { sessionOf } from './run-parts.ts';
import { recentRuns, type DeskRun } from '../desk/acts.ts';
import { runStand, STAND_WORD, unrun } from '../jobs/run-state.ts';

export { tookText } from './took.ts';
import { SHOW_HOW } from '@vantage/mcp';
import { besideOf, isRun, runsIn, runWhole, whereAddress, whereOf, windowOf, windowPart, type RunLane, type RunsAnswer, type RunWhole, type RunWho, RUNS_PAGE } from './runs.ts';

/** Where the hub draws runs: one scope's or workspace's, or one run. */
export const runsLink = (ctx: Pick<AppContext, 'config'>, id: string, part?: string): string => `${ctx.config.PUBLIC_URL}/runs/${encodeURIComponent(id)}${part ? `?w=${encodeURIComponent(part)}` : ''}`;


/** Who a run acted as: its agent on its machine, for its person. */
export function whoText(w: RunWho): string {
  const agent = w.agent ? `${w.agent}${w.machine && !w.agent.endsWith(` on ${w.machine}`) ? ` on ${w.machine}` : ''}` : 'an agent';
  return `${agent} for ${w.person}`;
}

/** A window as a person says it. */
export function windowText(a: Pick<RunsAnswer, 'window'>): string {
  return a.window.span === 'day' ? dayText(a.window.day) : `the week from ${dayText(a.window.day)}`;
}

/** Where a run's items stand now, so a reader sees a run that stopped with work left without opening it. */
function standing(l: RunLane): string {
  const keys = (now: NonNullable<RunLane['bars'][number]['now']>): string => l.bars.filter((b) => b.now === now).map((b) => b.key).join(', ');
  const said = [
    [keys('held'), 'at work on'],
    [keys('left'), 'stopped with work left, and nobody holds'],
    [keys('waits'), 'stopped on work that waits on a person or other work:'],
    [keys('taken'), 'another run now holds'],
  ].filter(([k]) => k);
  return said.map(([k, words]) => `; ${words} ${k}`).join('');
}

function laneLine(l: RunLane): string {
  const items = l.bars.map((b) => b.key);
  const tags = [...new Set(l.releases.map((r) => r.tag))];
  return `- runs/${l.id} "${l.name}", ${whoText(l)}, ${clockOf(l.started)} to ${clockOf(l.last)}, ${l.events} event${l.events === 1 ? '' : 's'}: ${items.join(', ') || 'no items you can see'}${standing(l)}${tags.length ? `; released in ${tags.join(', ')}` : ''}`;
}

/** The reader's own job runs in the window that failed or never ran, each with why, so their agent reads what broke (VAN-0002). */
function jobLines(jobs: readonly DeskRun[]): string[] {
  const broke = jobs.filter((j) => runStand(j.state) === 'failed' || unrun(runStand(j.state)));
  if (!broke.length) return [];
  const line = (j: DeskRun): string => `- runs/${j.run} ${j.template}, ${clockOf(j.at.toISOString())}: ${STAND_WORD[runStand(j.state)].word.toLowerCase()}${j.why ? `: ${j.why}` : ', and it said no reason'}`;
  return [`Your jobs that failed or did not run in this window (${broke.length}):`, ...broke.map(line)];
}

/** A window's runs as text, with the reader's own jobs that broke in it. */
export function runsText(a: RunsAnswer, jobs: readonly DeskRun[] = []): string {
  const where = whereAddress(a.where);
  const beside = besideOf(a.window);
  const whose = a.window.mine ? 'your own run' : 'run';
  const other = windowPart({ ...a.window, mine: !a.window.mine });
  const lines = [
    `runs/${where}#${windowPart(a.window)}: ${a.lanes.length}${a.more ? '+' : ''} ${whose}${a.lanes.length === 1 ? '' : 's'} in ${a.where.name} on ${windowText(a)}, newest first`,
    `earlier: vantage_read runs/${where}#${beside.earlier}; later: vantage_read runs/${where}#${beside.later}; a week: vantage_read runs/${where}#${windowPart({ ...a.window, span: 'week' })}; ${a.window.mine ? 'everyone' : 'only yours'}: vantage_read runs/${where}#${other}`,
  ];
  if (!a.lanes.length) lines.push(a.window.mine ? 'None of your agent runs acted on items you can see in this window.' : 'No agent run acted on items you can see in this window.');
  for (const l of a.lanes) lines.push(laneLine(l));
  if (a.more) lines.push(`More than ${RUNS_PAGE} runs acted. more: vantage_read runs/${where}#${a.more}`);
  lines.push(...jobLines(jobs));
  lines.push('One run whole: vantage_read runs/<run>');
  return lines.join('\n');
}

/** One item a run worked, in a line: size, time taken, release, and how it was checked. */
function itemLine(i: RunWhole['items'][number]): string {
  const took = i.shipped ? `took ${tookText(Date.parse(i.shipped) - Date.parse(i.claimed))}, shipped ${clockOf(i.shipped)}` : `not shipped (now ${i.state})`;
  const rel = i.releases.length ? ` in ${i.releases.join(', ')}` : '';
  const checked = i.proof.length ? `; checked: ${i.proof.join('; ')}` : i.summary ? '; its run record names no proof' : '; no run record yet';
  return `- ${i.key} ${i.title} (size ${i.size ?? 'none'}): ${took}${rel}${checked}`;
}

/** One run whole as text, or its events read on from a position. */
export function runText(ctx: Pick<AppContext, 'config'>, r: RunWhole, after?: number): string {
  const events = r.events.map((e) => `- ${clockOf(e.at)} ${e.key}: ${eventWhat(e.data, e.renewals)}`);
  const left = after === undefined ? `${r.total - r.events.length} more events.` : 'More events follow.';
  const more = r.next ? [`${left} more: vantage_read runs/${r.id}#events@${r.next}`] : [];
  if (after !== undefined) return [`runs/${r.id}#events@${after}: events of "${r.name}" after position ${after}, renewals folded`, ...events, ...more].join('\n');
  const h = r.handout;
  return [
    '---',
    `run: ${r.id}`,
    `name: ${r.name}`,
    `agent: ${r.agent ?? 'none named'}${r.client ? ` (${r.client})` : ''}`,
    `machine: ${r.machine ?? 'not known'}`,
    `for: ${r.person}`,
    `started: ${clockOf(r.started)}`,
    `last acted: ${clockOf(r.last)}`,
    `earlier run: ${r.before ? `runs/${r.before.id} (${r.before.name})` : 'none'}`,
    `later run: ${r.after ? `runs/${r.after.id} (${r.after.name})` : 'none'}`,
    `link: ${runsLink(ctx, r.id)}`,
    '---',
    '',
    '## Hand-out',
    '',
    ...(h ? [`Handed out by ${h.byName}, ${clockOf(h.at)}${h.from ? `, from run ${h.from}` : ''}:`, '', h.words, ...(h.items?.length ? ['', `Items: ${h.items.join(', ')}`] : []), ...(h.query ? ['', `Query: ${h.query}`] : [])] : ['None kept: the run shows only what it did.']),
    '',
    `## Items worked (${r.items.length})`,
    '',
    ...(r.items.length ? r.items.map(itemLine) : ['None.']),
    '',
    `## Items filed (${r.filed.length})`,
    '',
    ...(r.filed.length ? r.filed.map((f) => `- ${f.key} ${f.title}`) : ['None.']),
    '',
    `## Events (${r.total}, claim renewals folded)`,
    '',
    ...events,
    ...more,
  ].join('\n');
}

/** The reader's own run, for a session that does not know what its run is called. */
export const THIS_RUN = 'this';

/** What is left of a run's handout as text: whose turn each open piece is, and whether the run may write its closing reply. */
export function leftText(id: string, left: Left): string {
  const lines = (pieces: readonly LeftItem[]): string[] => pieces.map((x) => `- [${x.key} (${x.title})](${x.url}): ${x.why}`);
  const head = `runs/${id}#left: what is left of ${left.handout ? `"${left.handout}"` : 'this run\'s handout'}`;
  if (!left.handout && !left.next.length && !left.after.length && !left.person.length && !left.show.length) return [head, 'This run was handed no work, so nothing holds its turn open.'].join('\n');
  return [
    head,
    ...(left.next.length ? [`Yours now (${left.next.length}): work these before your closing reply.`, ...lines(left.next)] : []),
    ...(left.show.length ? [`Built and not shown (${left.show.length}): show these before your closing reply.`, ...lines(left.show), SHOW_HOW] : []),
    ...(left.after.length ? [`Yours after those (${left.after.length}):`, ...lines(left.after)] : []),
    ...(left.person.length ? [`Waits on a person or another run (${left.person.length}): name these in your closing reply.`, ...lines(left.person)] : []),
    ...(left.more ? [`Its handout reaches ${left.more} more items past what was read.`] : []),
    ...(left.next.length || left.show.length ? [] : ['Nothing left is yours now. Write your closing reply once.']),
  ].join('\n');
}

/** `runs/<run>` or `runs/<scope>`, with its part: a window for a scope; `events@<position>` or `left` for a run. `runs/this` is the reader's own run. */
export async function runsThing(ctx: AppContext, p: Principal, id: string, part: string | undefined): Promise<string> {
  if (!id) throw badRequest('runs/<scope> lists a scope\'s runs and runs/<run> reads one; name a scope id, a space slug, ~ for every space you may open, estate, a run, or this for your own run');
  const named = id === THIS_RUN ? runOf(p) : id;
  // A piece's own address opens its session (VAN-3167).
  const run = (await sessionOf(ctx.dbRead, p.orgId, named)) ?? named;
  const known = await isRun(ctx, p, run);
  if (part === 'left' && (known || id === THIS_RUN)) return leftText(id, await leftOf(ctx, p, run));
  if (known) {
    if (part === undefined) return runText(ctx, await runWhole(ctx, p, run));
    const m = /^events(?:@(\d+))?$/.exec(part);
    if (!m) throw badRequest(`runs/${id} has two parts: #left, what is left of its handout, and #events@<position>, which reads its events after that position`);
    const after = Number(m[1] ?? 0);
    return runText(ctx, await runWhole(ctx, p, run, { after }), after);
  }
  if (id === THIS_RUN) return 'runs/this: this session has acted on no item yet, so it has no run to read. Its run starts with its first claim.';
  const window = windowOf(part);
  const days = Math.ceil((Date.now() - window.from.getTime()) / 86_400_000) + 1;
  const [answer, jobs] = await Promise.all([runsIn(ctx, p, await whereOf(ctx, p, id), window), recentRuns(ctx, p, days, RUNS_PAGE * 5)]);
  return runsText(answer, jobs.filter((j) => j.at >= window.from && j.at < window.to));
}
