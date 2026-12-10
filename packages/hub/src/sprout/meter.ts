/**
 * The limits on one Sprout turn (VAN-5033 point 6): how many steps it may
 * take and what it may cost. A step is one answer of the model in the
 * turn's own loop, with the tools it calls. The cost is worked out as the
 * turn runs, from the tokens each answer reports and the deployment's
 * prices (revise/prices.ts), because Claude Code says what a turn cost
 * only when it ends.
 *
 * A turn past a limit is not cut off at once. Every tool it asks for from
 * then on is refused with words that tell Sprout to stop and say what it
 * did, so the turn ends with its own account. A turn that keeps going
 * anyway is stopped by the hub.
 */
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Counted, PriceTable } from '../revise/prices.ts';
import { usd } from '../revise/prices.ts';
import type { Tokens, TurnLimit } from './contract.ts';

/** What one turn may spend. */
export interface TurnBudget {
  /** Steps it may take before its tools are refused. */
  readonly steps: number;
  /** US dollars it may cost before its tools are refused. */
  readonly usd: number;
  /** Where `usd` comes from: the limit on every turn, or what the person or the organization has left, when that is less. */
  readonly from: 'cost' | 'allowance';
}

/** What a turn has taken of its limits so far. It goes with a turn that moves to another engine copy, so its limits hold across the move (VAN-5033 point 7). */
export interface Spent {
  readonly steps: number;
  /** Tool calls it made. */
  readonly calls: number;
  readonly costUsd: number;
  readonly tokens: Tokens;
  /** How long it has run, in milliseconds. */
  readonly ms: number;
}

/** Steps a turn may take past its limit, each with its tools refused, before the hub stops it. */
export const GRACE_STEPS = 3;
/** A turn that costs this many times its limit is stopped whatever it is doing. */
export const HARD_COST = 1.5;

const NONE: Counted = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

type Fields = Readonly<Record<string, unknown>>;
const fields = (v: unknown): Fields | undefined => (typeof v === 'object' && v !== null ? (v as Fields) : undefined);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The tokens a usage block reports, by kind. */
function counted(usage: unknown): Counted {
  const u = fields(usage);
  if (!u) return NONE;
  // Claude Code keeps what it caches for an hour, which costs more than the five minutes a plain write is kept.
  const hour = count(fields(u['cache_creation'])?.['ephemeral_1h_input_tokens']);
  return { input: count(u['input_tokens']), output: count(u['output_tokens']), cacheRead: count(u['cache_read_input_tokens']), cacheWrite: count(u['cache_creation_input_tokens']), cacheWrite1h: hour };
}

/** The most each count has been: an answer's usage grows as it streams, and is told more than once. */
const most = (a: Counted, b: Counted): Counted => ({
  input: Math.max(a.input, b.input),
  output: Math.max(a.output, b.output),
  cacheRead: Math.max(a.cacheRead, b.cacheRead),
  cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
  cacheWrite1h: Math.max(a.cacheWrite1h ?? 0, b.cacheWrite1h ?? 0),
});

export class TurnMeter {
  /** The answers of the turn's own loop, by the model's id for each. */
  private readonly answers = new Set<string>();
  /** Every answer's tokens, a subagent's too, by the model's id for it. */
  private readonly spent = new Map<string, { model: string; tokens: Counted }>();
  /** The answer now streaming in the turn's loop or in a subagent, by the call that started the subagent. */
  private readonly streaming = new Map<string | null, string>();
  private unnamed = 0;
  private limit: TurnLimit | undefined;
  /** Steps taken when the limit was reached. */
  private reachedAt = 0;
  private refused = 0;

  constructor(
    readonly budget: TurnBudget,
    private readonly prices: PriceTable,
    /** The model the turn runs on, for an answer that names none. */
    private readonly model: string,
    /** What the turn spent on the copies that ran it before, for a turn that moved. */
    private readonly before?: Spent,
  ) {}

  /** Steps the turn has taken, on every copy that ran it. */
  get steps(): number {
    return (this.before?.steps ?? 0) + this.answers.size;
  }

  /** The tokens the turn has used, on every copy that ran it. */
  get tokens(): Tokens {
    const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...this.before?.tokens };
    for (const a of this.spent.values()) {
      t.input += a.tokens.input;
      t.output += a.tokens.output;
      t.cacheRead += a.tokens.cacheRead;
      t.cacheWrite += a.tokens.cacheWrite;
    }
    return t;
  }

  /** What the turn has cost so far, in US dollars, by the deployment's prices. */
  get cost(): number {
    let sum = this.before?.costUsd ?? 0;
    for (const a of this.spent.values()) sum += this.prices.cost(a.model, a.tokens);
    return sum;
  }

  /** The limit the turn is past, once it is past one. */
  get reached(): TurnLimit | undefined {
    return this.limit;
  }

  /** Whether a limit cut the turn short: a tool was refused for it, or the hub stopped the turn. */
  get cut(): TurnLimit | undefined {
    return this.refused > 0 ? this.limit : undefined;
  }

  /** Reads one of Claude Code's messages into the count. */
  read(m: SDKMessage): void {
    if (m.type === 'assistant') {
      const message = fields(m.message);
      const id = typeof message?.['id'] === 'string' && message['id'] ? message['id'] : `unnamed-${++this.unnamed}`;
      if (m.parent_tool_use_id === null) this.answers.add(id);
      this.add(id, message?.['model'], message?.['usage']);
    } else if (m.type === 'stream_event') {
      const e = fields(m.event);
      if (e?.['type'] === 'message_start') {
        const message = fields(e['message']);
        if (typeof message?.['id'] !== 'string' || !message['id']) return void this.streaming.delete(m.parent_tool_use_id);
        this.streaming.set(m.parent_tool_use_id, message['id']);
        this.add(message['id'], message['model'], message['usage']);
      } else if (e?.['type'] === 'message_delta') {
        const id = this.streaming.get(m.parent_tool_use_id);
        if (id) this.add(id, undefined, e['usage']);
      }
    }
    this.check();
  }

  /** The words a refused tool call answers with, for Sprout to read. Counts the refusal. */
  refuse(): string {
    this.refused++;
    return `${this.why()} Call no more tools in this turn. Answer now, in a few lines: say what you did, what you found, and what is left to do. The person can send another message to go on.`;
  }

  /** Whether the hub must stop the turn now: it kept going past its limit. */
  get runaway(): boolean {
    if (!this.limit) return false;
    return this.steps - this.reachedAt > GRACE_STEPS || this.cost >= this.budget.usd * HARD_COST;
  }

  /** Marks the turn as cut short by the hub, and says so in words a person reads. */
  stopped(tools: number): string {
    this.refused++;
    return `${this.why()} Sprout was stopped before it summed up. It made ${tools} tool call${tools === 1 ? '' : 's'}. Send a message to go on.`;
  }

  /** The limit the turn reached, as a sentence. */
  private why(): string {
    if (this.limit === 'steps') return `This turn reached its limit of ${this.budget.steps} step${this.budget.steps === 1 ? '' : 's'}.`;
    if (this.limit === 'allowance') return `This turn reached the money left under the model's limits (${usd(this.budget.usd)}).`;
    return `This turn reached its cost limit of ${usd(this.budget.usd)}.`;
  }

  private add(id: string, model: unknown, usage: unknown): void {
    const had = this.spent.get(id);
    this.spent.set(id, { model: typeof model === 'string' && model ? model : (had?.model ?? this.model), tokens: most(had?.tokens ?? NONE, counted(usage)) });
  }

  private check(): void {
    if (this.limit) return;
    if (this.cost >= this.budget.usd) this.limit = this.budget.from;
    else if (this.steps > this.budget.steps) this.limit = 'steps';
    if (this.limit) this.reachedAt = this.steps;
  }
}

export const NO_TOKENS: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** What a turn has taken of its limits on every copy that ran it: the meter's count while one runs, else what the copies before it counted. */
export function spentOf(meter: TurnMeter | undefined, before: Spent | undefined, calls: number, ms: number): Spent {
  if (meter) return { steps: meter.steps, calls, costUsd: meter.cost, tokens: meter.tokens, ms };
  return { steps: before?.steps ?? 0, calls, costUsd: before?.costUsd ?? 0, tokens: before?.tokens ?? NO_TOKENS, ms };
}
