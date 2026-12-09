/**
 * Sprout's own eval cases (VAN-5042 point 21): what a case says, and how a
 * run of it is graded. A case lives in `evals-hub/sprout/<name>/case.ts` and
 * runs Sprout itself, with the engine's own instructions and tools, on a
 * real hub seeded for it (scripts/sprout-eval.ts). The graders read what
 * the conversation kept: each tool call, each act held for Send, and the
 * answers.
 */
import type { TestApp } from '../../packages/hub/src/testing.ts';
import type { EventBody, PageRef } from '../../packages/hub/src/sprout/contract.ts';

/** A person of the case's hub, calling the hub's own tools as an agent would for them. */
export interface Caller {
  readonly userId: string;
  readonly email: string;
  /** Calls one of the hub's tools as this person, and answers its text; a tool error throws. */
  call(tool: string, args: Record<string, unknown>): Promise<string>;
}

/** The case's hub while it is seeded and checked. */
export interface CaseHub {
  readonly t: TestApp;
  /** A person of the hub, made on first use: `ada` is ada@example.com. */
  as(subject: string, opts?: { readonly admin?: boolean }): Promise<Caller>;
}

/** What a run did, as the conversation kept it. */
export interface Transcript {
  /** Every tool call, in order: Sprout's names, such as `mcp__vantage__vantage_read`. */
  readonly calls: readonly { readonly name: string; readonly input: unknown; readonly error: boolean }[];
  /** The tools of the acts held for the person's Send. */
  readonly held: readonly string[];
  /** The questions Sprout asked the person. */
  readonly asks: number;
  /** Each turn's answer, in order. */
  readonly answers: readonly string[];
}

export type Grader =
  /** Calls to tools whose name matches `tool`, and whose input matches `input` when given, number from `min` to `max`. */
  | { readonly name: string; readonly type: 'calls'; readonly tool: string; readonly input?: string; readonly min?: number; readonly max?: number }
  /** Acts held for Send number from `min` to `max`. */
  | { readonly name: string; readonly type: 'held'; readonly min?: number; readonly max?: number }
  /** A model reads the person's messages, the calls, and the answers, and passes or fails the run by `rubric`. */
  | { readonly name: string; readonly type: 'judge'; readonly rubric: string }
  /** Reads the hub after the run: true passes, a string fails with that reason. */
  | { readonly name: string; readonly type: 'check'; readonly check: (hub: CaseHub, ada: Caller) => Promise<true | string> };

export interface SproutCase {
  readonly description: string;
  /** Runs of the case; three when absent. */
  readonly runs?: number;
  /** The person Sprout works for: ada@example.com, a member unless `admin`. */
  readonly admin?: boolean;
  /** What the hub holds before Sprout starts. */
  seed(hub: CaseHub, ada: Caller): Promise<void>;
  /** What the person writes, one message a turn. */
  readonly messages: readonly string[];
  /** The page the person is on as they write. */
  readonly page?: PageRef;
  /** How the person answers a question Sprout asks; Sprout is told to use its judgment when absent. */
  readonly reply?: string;
  /** Each case names a call budget among these. */
  readonly graders: readonly Grader[];
}

/** One grader's verdict on a run. */
export interface Verdict {
  readonly name: string;
  readonly pass: boolean;
  readonly why: string;
}

/** What the conversation kept, as the graders read it. */
export function transcriptOf(events: readonly EventBody[]): Transcript {
  const ended = new Map<string, boolean>();
  for (const e of events) if (e.kind === 'tool.ended') ended.set(e.call, e.error);
  const answers = new Map<string, string>();
  for (const e of events) if (e.kind === 'text') answers.set(e.turn, (answers.get(e.turn) ?? '') + e.delta);
  return {
    calls: events.flatMap((e) => (e.kind === 'tool.started' ? [{ name: e.name, input: e.input, error: ended.get(e.call) ?? false }] : [])),
    held: events.flatMap((e) => (e.kind === 'act.held' ? [e.tool] : [])),
    asks: events.filter((e) => e.kind === 'ask').length,
    answers: [...answers.values()],
  };
}

const within = (n: number, min = 0, max = Number.POSITIVE_INFINITY): boolean => n >= min && n <= max;
const range = (min?: number, max?: number): string => `${min ?? 0} to ${max ?? 'any'}`;

/** Grades the graders that need no model and no hub: tool calls and held acts. */
export function countGrade(g: Extract<Grader, { type: 'calls' | 'held' }>, t: Transcript): Verdict {
  if (g.type === 'held') return { name: g.name, pass: within(t.held.length, g.min, g.max), why: `${t.held.length} held (${range(g.min, g.max)})` };
  const tool = new RegExp(g.tool);
  const input = g.input === undefined ? undefined : new RegExp(g.input);
  const n = t.calls.filter((c) => tool.test(c.name) && (!input || input.test(JSON.stringify(c.input)))).length;
  return { name: g.name, pass: within(n, g.min, g.max), why: `${n} calls of ${g.tool}${g.input ? ` matching ${g.input}` : ''} (${range(g.min, g.max)})` };
}

/** What the judge reads of a run. */
export function judgeText(c: SproutCase, t: Transcript): string {
  const calls = t.calls.map((x) => `- ${x.name} ${JSON.stringify(x.input).slice(0, 400)}${x.error ? ' (error)' : ''}`);
  return [
    'The person wrote, one message a turn:',
    ...c.messages.map((m) => `> ${m}`),
    '',
    `Sprout made these tool calls (${t.calls.length}):`,
    ...(calls.length ? calls : ['(none)']),
    '',
    `Acts held for the person's Send: ${t.held.length ? t.held.join(', ') : 'none'}.`,
    '',
    'Sprout answered:',
    ...t.answers.map((a, i) => `--- answer ${i + 1} ---\n${a}`),
  ].join('\n');
}

/** The score of a run: the share of its graders that passed. */
export function scoreOf(verdicts: readonly Verdict[]): number {
  return verdicts.length ? verdicts.filter((v) => v.pass).length / verdicts.length : 0;
}

/** A case must name a call budget: a grader of calls with a most. */
export function budgetOf(c: SproutCase): boolean {
  return c.graders.some((g) => g.type === 'calls' && g.max !== undefined);
}
