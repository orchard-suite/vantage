/**
 * A plan with the work from outside it that a start brings along
 * (tracking/plan-along.ts), as its page draws it and as the press sends it:
 * which of it comes, once the reader leaves some out, and what the plan's
 * numbers are then. Pure, so the page and its tests say the same thing.
 */
import type { PlanPageModel } from './plan-page.ts';
import type { SprintRow } from './sprint-page.ts';
import { waitOnIt } from './go-words.ts';
import { splitOf, type StartSplit } from './start-words.ts';

/** One piece of unstarted work outside the plan that some of the plan waits behind. */
export interface AlongRow {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly type?: string;
  /** Its size as written, and the minutes of agent time work of its size took. */
  readonly tee?: string;
  readonly minutes?: number;
  readonly yes?: string;
  readonly no?: true;
  /** The plan it is in now, which it would leave. */
  readonly plan?: string;
  /** The plan's items that wait behind it, by key. */
  readonly behind: readonly string[];
  /** What waits on it directly, in the plan or of this same work. */
  readonly holds: readonly string[];
  readonly after: readonly string[];
  readonly epics: readonly string[];
}

export interface PlanAlong {
  readonly rows: readonly AlongRow[];
  /** Work someone set aside: a start never wakes it, so it stays the reader's to bring back. */
  readonly aside: readonly AlongRow[];
}

/** The rows that come: not left out, and still needed by the plan or by another that comes. */
export function coming(m: Pick<PlanPageModel, 'along' | 'sprint'>, left: ReadonlySet<string>): readonly AlongRow[] {
  const mine = new Set(m.sprint.rows.map((r) => r.key));
  const all = m.along?.rows.filter((r) => !left.has(r.key)) ?? [];
  const on = new Set<string>();
  // Work needed only by work that does not come is not needed.
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of all) if (!on.has(r.key) && r.holds.some((k) => mine.has(k) || on.has(k))) grew = !!on.add(r.key);
  }
  return all.filter((r) => on.has(r.key));
}

/** The plan as it would start: its rows and its numbers with the work that comes along. */
export interface PlanWith {
  readonly rows: readonly SprintRow[];
  readonly open: PlanPageModel['open'];
  readonly starting: StartSplit;
  readonly agent: PlanPageModel['agent'];
  readonly come: readonly AlongRow[];
}

export function withAlong(m: PlanPageModel, left: ReadonlySet<string>): PlanWith {
  const come = m.state === 'draft' ? coming(m, left) : [];
  if (m.state === 'running' && m.along?.rows.length) return { rows: [...m.sprint.rows, ...m.along.rows.filter((r) => !r.after.length).map(stuck)], open: m.open, starting: m.starting, agent: m.agent, come };
  if (!come.length) return { rows: m.sprint.rows, open: m.open, starting: m.starting, agent: m.agent, come };
  const on = new Set(come.map((r) => r.key));
  // A wait on an epic ends with its open parts, so it is met once all of those come.
  const met = (name: string): boolean => {
    if (on.has(name)) return true;
    const parts = m.along!.rows.filter((r) => r.epics.includes(name));
    return parts.length > 0 && parts.every((r) => on.has(r.key));
  };
  const waiting = m.sprint.rows.filter((r) => r.group !== 'shipped' && r.waits?.length);
  const outside = waiting.filter((r) => r.waits!.some((w) => w.outside && !met(w.name))).length;
  const rows = come.map((r): SprintRow => {
    const after = r.after.filter((k) => on.has(k));
    return {
      key: r.key,
      title: r.title,
      url: r.url,
      ...(r.type ? { type: r.type } : {}),
      ...(r.tee ? { tee: r.tee } : {}),
      ...(r.yes ? { yes: r.yes } : {}),
      ...(r.no ? { no: true as const } : {}),
      group: after.length ? 'waiting' : 'ready',
      note: after.length ? `waits on ${after[0]!}${after.length > 1 ? ` and ${after.length - 1} more` : ''}` : waitOnIt(r.behind.length),
      along: `Comes along when you start. ${r.plan ? `In ${r.plan} now.` : 'In no plan now.'}`,
    };
  });
  const s = splitOf(come);
  return {
    rows: [...m.sprint.rows, ...rows],
    open: { now: m.open.now + rows.filter((r) => r.group === 'ready' && !r.yes && !r.no).length, waits: waiting.length - outside, outside },
    starting: { mine: m.starting.mine + s.mine, asks: m.starting.asks + s.asks, who: [...new Set([...m.starting.who, ...s.who])], not: m.starting.not + s.not },
    agent: { minutes: m.agent.minutes + come.reduce((t, r) => t + (r.minutes ?? 0), 0), unmeasured: m.agent.unmeasured + come.filter((r) => r.minutes === undefined).length },
    come,
  };
}

/** Work nobody started that holds up a running plan: the reader's move, on the plan's own page. */
const stuck = (r: AlongRow): SprintRow => ({
  key: r.key,
  title: r.title,
  url: r.url,
  ...(r.type ? { type: r.type } : {}),
  ...(r.tee ? { tee: r.tee } : {}),
  group: 'you',
  note: waitOnIt(r.behind.length),
  along: `Nobody started it. ${r.plan ? `It is in another plan: ${r.plan}` : 'It is in no plan.'}`,
});

/** Work that goes with one of the rows into a running plan: it, and what waits on it on the way to the plan, the first to start first. */
export function chainOf(along: PlanAlong, key: string): readonly AlongRow[] {
  const by = new Map(along.rows.map((r) => [r.key, r]));
  const out = new Map<string, AlongRow>();
  const add = (k: string): void => {
    const r = by.get(k);
    if (!r || out.has(k)) return;
    out.set(k, r);
    r.holds.forEach(add);
  };
  add(key);
  return [...out.values()];
}

/** The puts that bring work into the plan, each before the plan's first item that waits behind it. */
export const bringActions = (plan: string, rows: readonly AlongRow[], order: readonly string[]): readonly { readonly verb: 'put'; readonly item: string; readonly plan: string; readonly place?: { readonly before: string } }[] =>
  rows.map((r) => {
    const before = order.find((k) => r.behind.includes(k));
    return { verb: 'put', item: r.key, plan, ...(before ? { place: { before } } : {}) };
  });
