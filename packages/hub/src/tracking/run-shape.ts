/**
 * A run as a runtime reports it on the item (VAN-3065), in the suite's run
 * shape (ORC-4007), one for every runtime: Vantage holds no field for one.
 */
export const RUN_OUTCOMES = ['done', 'failed', 'waiting', 'aborted', 'budget'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];
/** The ends that ask for a person: retry, refine, or withdraw. */
export const NEEDS_SOMEONE: readonly RunOutcome[] = ['failed', 'budget'];
export const STEP_STATUSES = ['started', 'done', 'failed', 'skipped'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];
/** What a person does about a run that ended asking for them; refine is a note to the next round, then retry. */
export const RUN_ACTS = ['retry', 'refine', 'withdraw'] as const;
export type RunAct = (typeof RUN_ACTS)[number];

/** A run starts: its runtime, agent, stage, lane, round, and what started it. */
export interface RunStart {
  readonly run: string;
  readonly runtime: string;
  readonly agent?: string;
  readonly stage?: string;
  readonly lane?: string;
  readonly round: number;
  /** What started it: person, event, or clock (ORC-4007). */
  readonly trigger: string;
}

/** One step of a run: its name, its status, and where to see it. */
export interface RunStep {
  readonly run: string;
  readonly step: string;
  readonly status: StepStatus;
  readonly links?: readonly string[];
}

/** The evidence a run brings for one line of the item's done-when list. */
export interface Evidence {
  readonly line: string;
  /** Links, item keys, or file ids on the item that prove it. */
  readonly proof: readonly string[];
}

/** A run ends: its outcome, whether trying again can help, and what it made, proved, and cost. */
export interface RunEnd {
  readonly run: string;
  readonly outcome: RunOutcome;
  /** Whether trying again can help (ORC-4007); asked of a run that failed. */
  readonly retry?: boolean;
  readonly summary?: string;
  readonly commits?: readonly string[];
  readonly pulls?: readonly string[];
  readonly pipelines?: readonly string[];
  readonly tests?: { readonly passed: number; readonly failed: number };
  readonly evidence?: readonly Evidence[];
  /** File ids on the item: screenshots and other proof. */
  readonly files?: readonly string[];
  /** The one of its files that is the run's summary page (VAN-3113); `summary` stays the run's words. */
  readonly report?: string;
  readonly seconds?: number;
  readonly cost?: { readonly amount: number; readonly currency: string; readonly tokens?: number };
}

/** The newest run on an item, folded from its run events. */
export interface LiveRun {
  readonly run: string;
  readonly runtime: string;
  readonly agent: string | null;
  readonly stage: string | null;
  readonly lane: string | null;
  readonly round: number;
  readonly trigger: string;
  readonly startedAt: string;
  /** The newest step and its status; null before the first. */
  readonly step: string | null;
  readonly status: StepStatus | null;
  readonly steps: number;
  /** How it ended; null while it works. */
  readonly outcome: RunOutcome | null;
  readonly retry: boolean | null;
  readonly endedAt: string | null;
  /** What a person did about how it ended; null until one did. */
  readonly acted: RunAct | null;
}

/** Whether the item's newest run ended asking for a person, and nobody has answered it yet. */
export const needsSomeone = (live: LiveRun | null): boolean => !!live && live.outcome !== null && NEEDS_SOMEONE.includes(live.outcome) && live.acted === null;
/** A note's addressee when no run works the item: the next round. */
export const NEXT_ROUND = 'next';
/** Whether a run works the item now: started, and not ended. */
export const working = (live: LiveRun | null): live is LiveRun => !!live && live.outcome === null;

/** A run's event as the item's log keeps it. */
export type RunEvent = ({ readonly type: 'run-started' } & RunStart) | ({ readonly type: 'run-stepped' } & RunStep) | ({ readonly type: 'run-ended' } & RunEnd) | { readonly type: 'run-acted'; readonly run: string; readonly act: RunAct };

/** The live run after one of its events; an event for a run that is not the live one changes nothing. */
export function liveAfter(live: LiveRun | null, d: RunEvent, at: string): LiveRun | null {
  if (d.type === 'run-started') return { run: d.run, runtime: d.runtime, agent: d.agent ?? null, stage: d.stage ?? null, lane: d.lane ?? null, round: d.round, trigger: d.trigger, startedAt: at, step: null, status: null, steps: 0, outcome: null, retry: null, endedAt: null, acted: null };
  if (live?.run !== d.run) return live;
  if (d.type === 'run-stepped') return { ...live, step: d.step, status: d.status, steps: live.steps + 1 };
  if (d.type === 'run-ended') return { ...live, outcome: d.outcome, retry: d.retry ?? null, endedAt: at };
  return { ...live, acted: d.act };
}
