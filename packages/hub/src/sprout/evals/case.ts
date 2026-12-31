/**
 * Sprout's own eval cases (VAN-5042 point 21): what a case says, and how a
 * run of it is graded. A case lives in `cases/<name>.ts`, listed in
 * `cases/index.ts`, and runs Sprout itself, with the engine's own
 * instructions and tools, on a hub in memory seeded for it (run.ts). The
 * graders read what the conversation kept: each tool call, each act held
 * for Send, and the answers.
 */
import type { FakeStore } from '../../files/fake-store.ts';
import type { AppContext } from '../../context.ts';
import type { Caller, CaseHub } from '../../evals/case-hub.ts';
import type { EventBody, PageRef } from '../contract.ts';
import type { ListedTemplate } from '../shared-runtime.ts';
import { isProgressLine } from '../progress-line.ts';

/**
 * Words in an error that say the machinery failed, not Sprout or a skill: a
 * usage limit, an overloaded or failed API call, a process that could not
 * start, a run cut short. The eval gate reads its harness's errors with it
 * too (VAN-5014).
 */
export const MACHINERY = /hit your .*limit|usage limit|rate.?limit|\b429\b|\b529\b|overloaded|api error|E2BIG|ENOMEM|out of memory|posix_spawn|interrupted|point the case at a smaller plugin directory/i;

export type { Caller, CaseHub } from '../../evals/case-hub.ts';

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
  /** Tool calls made after a reply with substance in the same turn: work done after answering, which buries the answer. */
  readonly late: number;
}

export type Grader =
  /** Calls to tools whose name matches `tool`, and whose input matches `input` when given, number from `min` to `max`. */
  | { readonly name: string; readonly type: 'calls'; readonly tool: string; readonly input?: string; readonly min?: number; readonly max?: number }
  /** Acts held for Send number from `min` to `max`. */
  | { readonly name: string; readonly type: 'held'; readonly min?: number; readonly max?: number }
  /** Tool calls made after a reply with substance number at most `max`: the answer is the turn's last word. */
  | { readonly name: string; readonly type: 'late'; readonly max: number }
  /** A model reads the person's messages, the calls, and the answers, and passes or fails the run by `rubric`. */
  | { readonly name: string; readonly type: 'judge'; readonly rubric: string }
  /** Every answer matches `pattern`, a regular expression with `flags`. */
  | { readonly name: string; readonly type: 'answers'; readonly pattern: string; readonly flags?: string }
  /** Reads the hub after the run: true passes, a string fails with that reason. */
  | { readonly name: string; readonly type: 'check'; readonly check: (hub: CaseHub, ada: Caller, files: FakeStore | undefined) => Promise<true | string> };

export interface SproutCase {
  readonly description: string;
  /** Runs of the case; three when absent. */
  readonly runs?: number;
  /** The estate's layer of instructions the case runs under; a check of an estate's layer runs only the cases that name none, under the layer it checks. */
  readonly estate?: string;
  /** The persona's text the case runs under, as the organization's default (VAN-5046); a check of a layer runs only the cases that name neither. */
  readonly persona?: string;
  /** The name that persona gives Sprout; none is Sprout. */
  readonly called?: string;
  /** The agent templates the catalog lists beside the chat's own, each held by everyone. */
  readonly templates?: readonly ListedTemplate[];
  /** The person Sprout works for: ada@example.com, a member unless `admin`. */
  readonly admin?: boolean;
  /** Fills the file store its person signs in to, with the file tools switched on; a case with none has no file tools. */
  readonly files?: (store: FakeStore) => void;
  /** What the estate's catalog answers ada and bob, by path; it shows nobody else a thing. A case with none reads no catalog. */
  readonly catalog?: Readonly<Record<string, unknown>>;
  /** What the hub holds before Sprout starts. */
  seed(hub: CaseHub, ada: Caller): Promise<void>;
  /** What the person writes, one message a turn. None: the seed opened the conversation through the hub, its first message waiting, and the run takes that one turn. */
  readonly messages: readonly string[];
  /** The page the person is on as they write. */
  readonly page?: PageRef;
  /** How the person answers a question Sprout asks; Sprout is told to use its judgment when absent. */
  readonly reply?: string;
  /** Each case names a call budget among these. */
  readonly graders: readonly Grader[];
  /** A case of a job Sprout runs with no conversation, such as the Desk's morning read: it runs the job on the seeded hub and answers what it did, in place of the person's messages. */
  readonly act?: (hub: CaseHub, ada: Caller) => Promise<Transcript>;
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
  // A reply is whole once a tool starts after it: from a reply with substance on, every call in its turn is late.
  const blocks = new Map<string, string>();
  const answered = new Set<string>();
  let late = 0;
  for (const e of events) {
    if (e.kind === 'text') blocks.set(`${e.turn}:${e.block}`, (blocks.get(`${e.turn}:${e.block}`) ?? '') + e.delta);
    if (e.kind !== 'tool.started' || e.parent !== undefined) continue;
    if (answered.has(e.turn)) late += 1;
    else if ([...blocks].some(([k, text]) => k.startsWith(`${e.turn}:`) && !isProgressLine(text))) {
      answered.add(e.turn);
      late += 1;
    }
  }
  return {
    calls: events.flatMap((e) => (e.kind === 'tool.started' ? [{ name: e.name, input: e.input, error: ended.get(e.call) ?? false }] : [])),
    held: events.flatMap((e) => (e.kind === 'act.held' ? [e.tool] : [])),
    asks: events.filter((e) => e.kind === 'ask').length,
    answers: [...answers.values()],
    late,
  };
}

const within = (n: number, min = 0, max = Number.POSITIVE_INFINITY): boolean => n >= min && n <= max;
const range = (min?: number, max?: number): string => `${min ?? 0} to ${max ?? 'any'}`;

/** Grades the graders that need no model and no hub: tool calls, held acts, and the answers' words. */
export function countGrade(g: Extract<Grader, { type: 'calls' | 'held' | 'answers' | 'late' }>, t: Transcript): Verdict {
  if (g.type === 'late') return { name: g.name, pass: t.late <= g.max, why: `${t.late} calls after a reply with substance (at most ${g.max})` };
  if (g.type === 'answers') {
    const re = new RegExp(g.pattern, g.flags);
    const off = t.answers.findIndex((a) => !re.test(a));
    return { name: g.name, pass: t.answers.length > 0 && off < 0, why: !t.answers.length ? 'no answer' : off < 0 ? `every answer matches ${g.pattern}` : `answer ${off + 1} does not match ${g.pattern}: ${t.answers[off]!.slice(-160)}` };
  }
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
    ...(c.messages.length ? c.messages.map((m) => `> ${m}`) : ['(the hub sent the one message, from what the seed made; the rubric says what it was)']),
    '',
    `Sprout made these tool calls (${t.calls.length}):`,
    ...(calls.length ? calls : ['(none)']),
    '',
    `Acts held for the person's Send: ${t.held.length ? t.held.join(', ') : 'none'}.`,
    `Tool calls after it had already answered: ${t.late}.`,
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
