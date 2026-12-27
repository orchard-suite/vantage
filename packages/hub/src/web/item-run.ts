/**
 * An initiative's run sheet (VAN-3181): the head of the page of an item
 * with open parts. It says how the initiative stands in a word, its parts
 * done of the total, the part at work and its builder, the agent time it
 * likely still takes, what shipped and when, the parts still to run in the
 * order they run, and what it waits on and what waits on it. The
 * card's Start starts it whole, or it names the started work that carries it, and each part after
 * the first offers start from the top (VAN-5063). It reads the same plan
 * the schedule draws, so the order of parts is the one Orchestrate shows.
 */
import { minutesText, partsOf, runOf, standingOf, waitedBy, waitsOutside, workLeft, startPlan, type ScheduleData, type StartAsk, type Standing } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { scheduleOf } from '../tracking/schedule.ts';
import { kindPlace } from '../tracking/scope-map.ts';
import { dayOf, shortDay } from '../day.ts';

/** How many parts still to run the sheet lists before it counts the rest. */
const LISTED = 12;

/** A link to an item, by its key and title. */
export interface RunRef {
  readonly key: string;
  readonly title: string;
  readonly url?: string;
}

/** A part still to run, in order, with what a start from the top would start. */
export interface RunPart extends RunRef {
  readonly live?: true;
  /** Start from the top: every part from the first up to this one. */
  readonly start?: StartAsk;
}

/** One wait across the initiative's edge, said in words. */
export interface RunCrossing extends RunRef {
  readonly says: string;
}

export interface RunSheet {
  readonly word: Standing['word'];
  readonly tone: Standing['tone'];
  readonly done: number;
  readonly total: number;
  /** The agent time it likely still takes, in words. */
  readonly left: string;
  readonly live?: RunRef & { readonly builder?: string };
  /** Its newest shipped parts, newest first, each with its day. */
  readonly shipped: readonly (RunRef & { readonly at: string; readonly day: string })[];
  readonly earlier: number;
  readonly next: readonly RunPart[];
  readonly more: number;
  /** How many of the parts still to run wait on nothing open: they can start now. */
  readonly free: number;
  readonly waits: readonly RunCrossing[];
  readonly waitedBy: readonly RunCrossing[];
  /** Starting the initiative whole, when it can start here. */
  readonly whole?: StartAsk;
  /** The started work that carries it, when some does. */
  readonly carried?: RunRef;
  /** Why it cannot start here, when it cannot. */
  readonly why?: string;
}

const ref = (r: { readonly key: string; readonly title: string; readonly short?: string; readonly url?: string }): RunRef => ({ key: r.key, title: r.short ?? r.title, ...(r.url ? { url: r.url } : {}) });

/** The run sheet of `key` in a schedule read with it as an initiative of its own; none when it has no open part there. */
export function runSheet(d: ScheduleData, key: string, holder?: string): RunSheet | undefined {
  const p = d.programs.find((x) => x.streams.some((s) => s.key === key));
  const s = p?.streams.find((x) => x.key === key);
  if (!p || !s) return undefined;
  const run = runOf(p, key);
  const standing = standingOf(run, s);
  const parts = partsOf(s, run);
  const left = workLeft(run);
  const at = run.find((c) => c.live);
  const builder = at ? p.lanes.find((l) => l.cards.includes(at.key))?.builder?.name : undefined;
  const plan = startPlan(d, p, key);
  const first = run.findIndex((c) => !c.live);
  const name = (k: string): string => run.find((c) => c.key === k)?.short ?? run.find((c) => c.key === k)?.title ?? k;
  const next = run.slice(0, LISTED).map((c, i): RunPart => {
    const start = !c.live && i > first ? startPlan(d, p, key, c.key)?.ask : undefined;
    return { ...ref(c), ...(c.live ? { live: true as const } : {}), ...(start ? { start } : {}) };
  });
  return {
    word: standing.word,
    tone: standing.tone,
    done: parts.done,
    total: parts.total,
    left: run.length ? `Likely ${minutesText(left.likely)} of agent time, ${minutesText(left.late)} at the latest` : s.open ? `${s.open} part${s.open === 1 ? '' : 's'} left` : 'Nothing left to run',
    ...(at ? { live: { ...ref(at), ...(builder ? { builder } : {}) } } : s.held && holder ? { live: { ...ref(s), builder: holder } } : {}),
    shipped: s.recent.map((r) => ({ ...ref(r), at: r.at, day: shortDay(dayOf(r.at)) })),
    earlier: Math.max(0, s.shipped - s.recent.length),
    next,
    more: Math.max(0, Math.max(s.open, run.length) - next.length),
    free: run.filter((c) => !c.live && !c.waitsOn.length).length,
    waits: waitsOutside(d, p, key).map((w) => ({ key: w.key, title: w.title ?? w.key, ...(w.url ? { url: w.url } : {}), says: `${name(w.part)} waits on it` })),
    waitedBy: waitedBy(d, key).map((w) => ({ key: w.key, title: w.title ?? w.key, ...(w.url ? { url: w.url } : {}), says: `waits on ${name(w.part)}` })),
    ...(plan?.ask ? { whole: plan.ask } : {}),
    ...(s.startedBy ? { carried: ref(s.startedBy) } : {}),
    ...(plan?.why && !s.startedBy ? { why: plan.why } : {}),
  };
}

/** The run sheet of an open item with parts, read from the plan of its kind's program. */
export async function runSheetOf(ctx: AppContext, p: Principal, f: Found, holder?: string): Promise<RunSheet | undefined> {
  if (f.item.class === 'done' || f.item.class === 'parked') return undefined;
  const d = await scheduleOf(ctx, p, [await kindPlace(ctx, p, f.kind)], { person: false, top: f.item.key });
  return runSheet(d, f.item.key, holder);
}
