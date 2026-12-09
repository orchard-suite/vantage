/**
 * Claude Code for Sprout's tests: its messages as a test writes them, with
 * only the fields Sprout reads, and a session that plays a script of turns
 * in place of the real process.
 */
import type { PermissionResult, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Session, SessionOptions, StartSession } from './session.ts';

export const TEST_SESSION = 'ses_test';
export const TEST_MODEL = 'claude-test';

type Fields = Record<string, unknown>;

/** A message of Claude Code's with the fields every one carries. */
function sdk(m: Fields): SDKMessage {
  return { uuid: '00000000-0000-4000-8000-000000000000', session_id: TEST_SESSION, ...m } as unknown as SDKMessage;
}

const stream = (event: Fields, parent: string | null = null): SDKMessage => sdk({ type: 'stream_event', event, parent_tool_use_id: parent });

export const init = (model = TEST_MODEL, session = TEST_SESSION): SDKMessage => sdk({ type: 'system', subtype: 'init', model, session_id: session });
/** A new model call: its content indexes start again from 0. */
export const messageStart = (): SDKMessage => stream({ type: 'message_start', message: {} });
export const blockStart = (index: number, type: 'text' | 'thinking' | 'tool_use'): SDKMessage => stream({ type: 'content_block_start', index, content_block: { type } });
export const textDelta = (index: number, text: string, parent: string | null = null): SDKMessage => stream({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } }, parent);
export const thinkingDelta = (index: number, thinking: string): SDKMessage => stream({ type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking } });

export const toolCall = (id: string, name: string, input: unknown, parent: string | null = null): SDKMessage =>
  sdk({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: parent });

export const toolResult = (id: string, content: string | readonly Fields[], isError = false): SDKMessage =>
  sdk({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, parent_tool_use_id: null });

const usage = (input: number, output: number, cacheRead = 0): Fields => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: 0 });

/** One whole answer of the model, as Claude Code reports it: the model's id for it, the tokens it used, and the tool it calls, if any. */
export const answer = (id: string, input: number, output: number, call?: { readonly id: string; readonly name: string; readonly input: unknown }, parent: string | null = null): SDKMessage =>
  sdk({ type: 'assistant', message: { id, model: TEST_MODEL, usage: usage(input, output), content: call ? [{ type: 'tool_use', ...call }] : [] }, parent_tool_use_id: parent });
/** A whole answer with the usage block as the model's API words it. */
export const answerUsing = (id: string, used: Fields, model = TEST_MODEL): SDKMessage => sdk({ type: 'assistant', message: { id, model, usage: used, content: [] }, parent_tool_use_id: null });
/** An answer starting to stream, and the count it gives as it grows. */
export const answerStart = (id: string, input: number, parent: string | null = null): SDKMessage => stream({ type: 'message_start', message: { id, model: TEST_MODEL, usage: usage(input, 0) } }, parent);
export const answerDelta = (output: number, parent: string | null = null): SDKMessage => stream({ type: 'message_delta', delta: {}, usage: { output_tokens: output } }, parent);

/** A turn's end; `cost` is Claude Code's running total for the session. */
export const done = (cost: number, input = 10, output = 5, cacheRead = 0): SDKMessage => sdk({ type: 'result', subtype: 'success', is_error: false, result: 'ok', total_cost_usd: cost, usage: usage(input, output, cacheRead) });
/** The subscription's usage limits as Claude Code tells them. */
export const rateLimit = (status: 'allowed' | 'allowed_warning' | 'rejected', o: { readonly utilization?: number; readonly resetsAt?: number; readonly rateLimitType?: 'five_hour' | 'seven_day' } = {}): SDKMessage => sdk({ type: 'rate_limit_event', rate_limit_info: { status, ...o }, uuid: 'u', session_id: 's' });
/** Claude Code's guess at the next message, which it sends after a turn's result. */
export const suggestion = (text: string): SDKMessage => sdk({ type: 'prompt_suggestion', suggestion: text });
export const failed = (cost: number, errors: readonly string[]): SDKMessage => sdk({ type: 'result', subtype: 'error_during_execution', is_error: true, errors, total_cost_usd: cost, usage: usage(0, 0) });

export const taskStarted = (task: string, description: string, call?: string): SDKMessage => sdk({ type: 'system', subtype: 'task_started', task_id: task, description, ...(call ? { tool_use_id: call } : {}) });
export const taskEnded = (task: string, status: 'completed' | 'failed' | 'stopped', summary: string): SDKMessage => sdk({ type: 'system', subtype: 'task_notification', task_id: task, status, summary });
export const compacted = (trigger: 'manual' | 'auto', before: number, after?: number): SDKMessage =>
  sdk({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger, pre_tokens: before, ...(after !== undefined ? { post_tokens: after } : {}) } });

/** What one turn of the script has to work with. */
export interface Turn {
  readonly say: (m: SDKMessage) => void;
  readonly o: SessionOptions;
  /** Settles when the run interrupts the turn. */
  readonly stopped: Promise<void>;
  /** Asks the run whether a tool may run, as Claude Code does. */
  readonly ask: (name: string, call: string, input: Fields) => Promise<PermissionResult | null>;
}

export type Step = (t: Turn) => Promise<void>;

/** Messages handed over as they come, until the end. */
class Channel<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private waiting: ((r: IteratorResult<T>) => void) | undefined;
  private ended = false;

  push(v: T): void {
    if (this.ended) return;
    const w = this.waiting;
    this.waiting = undefined;
    if (w) w({ value: v, done: false });
    else this.items.push(v);
  }

  end(): void {
    this.ended = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = undefined;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const v = this.items.shift();
        if (v !== undefined) return Promise.resolve({ value: v, done: false });
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

const textOf = (m: SDKUserMessage): string => (typeof m.message.content === 'string' ? m.message.content : m.message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'));

/** Claude Code playing a script: each message the run sends takes the next step. */
export class FakeClaude {
  readonly starts: SessionOptions[] = [];
  readonly received: string[] = [];
  /** Each message whole, files and all. */
  readonly messages: SDKUserMessage[] = [];
  readonly models: (string | undefined)[] = [];
  readonly modes: string[] = [];
  readonly efforts: (string | null)[] = [];
  closes = 0;
  /** Set to make the next start fail. */
  failStart: string | undefined;

  /** `play`: the step for a message the script has no step left for, chosen by its words. */
  constructor(
    private readonly steps: Step[],
    private readonly play?: (text: string) => Step,
  ) {}

  /** More steps, for turns the test sends later. */
  then(...steps: Step[]): this {
    this.steps.push(...steps);
    return this;
  }

  readonly start: StartSession = async (input, o) => {
    if (this.failStart) throw new Error(this.failStart);
    this.starts.push(o);
    const out = new Channel<SDKMessage>();
    let interrupt = (): void => undefined;
    /** An interrupt that came before the turn's message was read stops that turn at once. */
    let early = false;
    let inTurn = false;
    let ac = new AbortController();
    void (async () => {
      for await (const m of input) {
        this.received.push(textOf(m));
        this.messages.push(m);
        out.push(init(o.model ?? TEST_MODEL));
        const step = this.steps.shift() ?? this.play?.(textOf(m));
        if (!step) break;
        ac = new AbortController();
        const stopped = new Promise<void>((resolve) => (interrupt = resolve));
        if (early) {
          early = false;
          ac.abort();
          interrupt();
        }
        inTurn = true;
        await step({ say: (x) => out.push(x), o, stopped, ask: (name, call, fields) => o.canUseTool(name, fields, { signal: ac.signal, toolUseID: call, requestId: call }) });
        inTurn = false;
      }
      out.end();
    })();
    const session: Session = {
      [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
      interrupt: async () => {
        if (!inTurn) early = true;
        ac.abort();
        interrupt();
      },
      setModel: async (m) => void this.models.push(m),
      setPermissionMode: async (m) => void this.modes.push(m),
      setEffort: async (e) => void this.efforts.push(e),
      close: () => {
        this.closes++;
        out.end();
      },
    };
    return session;
  };
}

/** Waits for a condition the run reaches on its own, failing after a while. */
export async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`waited ${ms}ms; last saw ${JSON.stringify(v)}`);
    await Bun.sleep(5);
  }
}
