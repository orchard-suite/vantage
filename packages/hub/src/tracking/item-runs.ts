/**
 * The runs on one item, read (VAN-3065): each round a runtime reported,
 * newest first, with its steps, its end, and what a person did about it.
 * The item page's runs panel and the text read `<key>#runs` draw the same
 * rounds, so a person and an agent read one answer, a page at a time.
 */
import type { AppContext } from '../context.ts';
import { people } from './read.ts';
import type { Found } from './access.ts';
import type { EventData, RunAct, RunEnd, RunStart, StepStatus } from './state.ts';
import { ACTED } from './live-run.ts';

/** The most rounds one read lists; the answer names the read that goes on. */
export const ROUNDS_PAGE = 5;
/** The most steps one round lists; the earlier ones are counted. */
export const STEPS_SHOWN = 30;

export interface Step {
  readonly step: string;
  readonly status: StepStatus;
  readonly links: readonly string[];
  readonly at: string;
}

/** One round of a run on the item. */
export interface Round extends Omit<RunStart, 'agent' | 'stage' | 'lane'> {
  readonly agent: string | null;
  readonly stage: string | null;
  readonly lane: string | null;
  readonly at: string;
  /** Its position, where a read before it goes on. */
  readonly position: number;
  /** The newest steps, oldest first, and how many came before them. */
  readonly steps: readonly Step[];
  readonly earlier: number;
  readonly end: (Omit<RunEnd, 'run'> & { readonly at: string }) | null;
  readonly acted: { readonly act: RunAct; readonly by: string; readonly at: string } | null;
}

type RunEvent = Extract<EventData, { type: 'run-started' | 'run-stepped' | 'run-ended' | 'run-acted' }>;

/** One event of a run's round, as the history holds it. */
export interface RoundRow {
  readonly position: string;
  readonly data: EventData;
  readonly at: Date;
  readonly actor_id: string | null;
}

const ROUND_TYPES: ReadonlySet<string> = new Set(['run-started', 'run-stepped', 'run-ended', 'run-acted'] satisfies RunEvent['type'][]);
const isRound = (r: RoundRow): r is RoundRow & { readonly data: RunEvent } => ROUND_TYPES.has(r.data.type);

/** The rounds on an item, newest first: a page of them, started before `before` when it is given. `history` is the item's whole history when its reader already holds it, oldest first. */
export async function roundsOf(ctx: AppContext, f: Found, opts: { readonly before?: number; readonly history?: readonly RoundRow[] } = {}): Promise<{ rounds: Round[]; total: number; next?: number }> {
  const rows = opts.history?.filter(isRound) ?? await ctx.db.query<{ position: string; data: RunEvent; at: Date; actor_id: string | null }>(
    "select position, data, at, actor_id from item_events where item_id = $1 and type in ('run-started', 'run-stepped', 'run-ended', 'run-acted') order by position",
    [f.item.id],
  );
  const who = await people(ctx, rows.filter((r) => r.data.type === 'run-acted').map((r) => r.actor_id));
  type Building = Omit<Round, 'steps' | 'earlier'> & { allSteps: Step[] };
  const all: Building[] = [];
  for (const r of rows) {
    const d = r.data;
    const at = r.at.toISOString();
    if (d.type === 'run-started') {
      all.push({ run: d.run, runtime: d.runtime, agent: d.agent ?? null, stage: d.stage ?? null, lane: d.lane ?? null, round: d.round, trigger: d.trigger, at, position: Number(r.position), allSteps: [], end: null, acted: null });
      continue;
    }
    // A step, end, or act belongs to the newest round of its run.
    const round = all.findLast((x) => x.run === d.run);
    if (!round) continue;
    if (d.type === 'run-stepped') round.allSteps.push({ step: d.step, status: d.status, links: d.links ?? [], at });
    else if (d.type === 'run-ended') {
      const { type: _type, run: _run, ...end } = d;
      Object.assign(round, { end: { ...end, at } });
    } else Object.assign(round, { acted: { act: d.act, by: who.get(r.actor_id ?? '') ?? 'a person', at } });
  }
  const newest = all.filter((x) => opts.before === undefined || x.position < opts.before).reverse();
  const page = newest.slice(0, ROUNDS_PAGE).map(({ allSteps, ...x }): Round => ({ ...x, steps: allSteps.slice(-STEPS_SHOWN), earlier: Math.max(0, allSteps.length - STEPS_SHOWN) }));
  const more = newest.length > ROUNDS_PAGE ? page.at(-1)!.position : undefined;
  return { rounds: page, total: all.length, ...(more !== undefined ? { next: more } : {}) };
}

/** One round as lines of text: its start, each step, its end, and the act on it. */
export function roundText(r: Round): string[] {
  const head = `round ${r.round}, run ${r.run} on ${r.runtime}${r.agent ? `, ${r.agent}` : ''}${r.stage ? `, stage ${r.stage}` : ''}${r.lane ? `, lane ${r.lane}` : ''}, by ${r.trigger}, started ${r.at}`;
  const steps = r.steps.map((s) => `  ${s.status} ${s.step}${s.links.length ? ` (${s.links.join(', ')})` : ''}`);
  const e = r.end;
  const end = e
    ? [
        `  ended ${e.outcome} ${e.at}${e.retry === false ? ', trying again will not help' : e.retry ? ', trying again may help' : ''}${e.seconds !== undefined ? `, ${Math.round(e.seconds)}s` : ''}${e.cost ? `, cost ${e.cost.amount.toFixed(2)} ${e.cost.currency}${e.cost.tokens !== undefined ? `, ${e.cost.tokens} tokens` : ''}` : ''}`,
        ...(e.summary ? [`  summary: ${e.summary}`] : []),
        ...(e.report ? [`  report: ${e.report}, its summary page`] : []),
        ...(e.tests ? [`  tests: ${e.tests.passed} passed, ${e.tests.failed} failed`] : []),
        ...(['commits', 'pulls', 'pipelines', 'files'] as const).flatMap((k) => (e[k]?.length ? [`  ${k}: ${e[k]!.join(', ')}`] : [])),
        ...(e.evidence ?? []).map((x) => `  evidence: ${x.line}: ${x.proof.length ? x.proof.join(', ') : 'none yet'}`),
      ]
    : ['  working now'];
  const acted = r.acted ? [`  ${ACTED[r.acted.act]} by ${r.acted.by} ${r.acted.at}`] : [];
  return [head, ...(r.earlier ? [`  ${r.earlier} earlier steps`] : []), ...steps, ...end, ...acted];
}

/** `<key>#runs`, and `#runs<position>` to read on. */
export async function runsPart(ctx: AppContext, f: Found, before?: number): Promise<string> {
  const r = await roundsOf(ctx, f, before !== undefined ? { before } : {});
  if (!r.total) return `${f.item.key} runs: none reported. A runtime reports each run as it goes (guide#the-live-run-on-an-item)`;
  return [`${f.item.key} runs: ${r.total} rounds, newest first`, ...r.rounds.map((x) => roundText(x).join('\n')), ...(r.next ? [`more: vantage_read ${f.item.key}#runs<${r.next}`] : [])].join('\n\n');
}
