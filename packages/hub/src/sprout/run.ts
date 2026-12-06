/**
 * One conversation running on this copy of the hub, while it holds the
 * conversation's lease. It takes one waiting message at a time into a
 * Claude Code session it keeps open between turns, writes what the turn
 * does as events, and answers the tools a person answers (a question, a
 * plan) by waiting for them. Every other tool runs without asking
 * (ORC-0063 point 10), until the turn reaches its limit of steps or money
 * (meter.ts). Text streams in small batches; every other event is
 * written at once and in order.
 */
import type { CanUseTool, PermissionMode, PermissionResult, SDKMessage, SDKResultMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { actsWaiting, untoldActs } from './acts.ts';
import type { Answer, Ask, ConversationMode, EventBody, HeldAct, Question, Tokens, TurnOutcome } from './contract.ts';
import { pricesOf } from '../revise/prices.ts';
import { titleFrom, withPage } from './instructions.ts';
import { TurnMeter, type TurnBudget } from './meter.ts';
import { append, setSession, takeNext, type ConversationRow } from './store.ts';
import { TurnReader } from './translate.ts';
import { recordTurn } from './usage.ts';

/** Text waits this long for more before it is written, so a long answer is tens of events, not thousands. */
export const FLUSH_MS = 150;
/** A conversation with nothing to do keeps its session this long, warm for the next message, then lets it go. */
export const IDLE_MS = 10 * 60_000;

/** The part of Claude Code's query a run uses. */
export interface Session extends AsyncIterable<SDKMessage> {
  interrupt(): Promise<unknown>;
  setModel(model?: string): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<unknown>;
  close(): void;
}

export interface SessionOptions {
  readonly conversationId: string;
  readonly model: string | undefined;
  readonly resume: string | undefined;
  readonly mode: ConversationMode;
  /** Each MCP server the session holds, by the name Claude Code knows it by. */
  readonly tools: Readonly<Record<string, McpServer>>;
  /** What Sprout is told of its outside tools, when it has any to speak of. */
  readonly outside: string | undefined;
  readonly person: string;
  readonly canUseTool: CanUseTool;
}

/** The tools a session holds, worked out when it opens, and how to let them go. */
export interface Door {
  readonly servers: Readonly<Record<string, McpServer>>;
  readonly outside?: string | undefined;
  close(): Promise<void>;
}

/** Tells the conversation a call was kept for its person's Send, so its card shows. */
export type Held = (e: { readonly act: string; readonly tool: string; readonly body: HeldAct }) => Promise<void>;

/** Starts Claude Code on a stream of messages: the engine's starts it for real, a test's plays a script. */
export type StartSession = (input: AsyncIterable<SDKUserMessage>, o: SessionOptions) => Promise<Session>;

export interface RunDeps {
  readonly ctx: AppContext;
  /** The person's own tools: the hub's, behind its door, and their outside tools at the runtime's gate. A call they hold for the person's Send is told through `held`. */
  readonly door: (held: Held) => Promise<Door>;
  readonly person: string;
  readonly start: StartSession;
  /** Whether the person may run a turn now: why not (their limit, no credential), or what the turn may spend. */
  readonly allow: () => Promise<{ readonly refused: string } | TurnBudget>;
  /** The run let its session go; the engine gives up the lease. */
  readonly closed: (id: string) => void;
  /** A turn ended: the engine lets the next one in, this conversation's or another's. */
  readonly ended: (id: string) => void;
}

/** Messages for Claude Code, handed over as they come. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private readonly items: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | undefined;
  private ended = false;

  push(m: SDKUserMessage): void {
    const w = this.waiting;
    this.waiting = undefined;
    if (w) w({ value: m, done: false });
    else this.items.push(m);
  }

  end(): void {
    this.ended = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = undefined;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const m = this.items.shift();
        if (m) return Promise.resolve({ value: m, done: false });
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

function userMessage(text: string): SDKUserMessage {
  return { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, origin: { kind: 'human' } };
}

function questionsOf(input: Record<string, unknown>): Question[] {
  const qs = input['questions'];
  if (!Array.isArray(qs)) return [];
  return qs.flatMap((q: unknown): Question[] => {
    if (typeof q !== 'object' || q === null) return [];
    const question = 'question' in q && typeof q.question === 'string' ? q.question : '';
    const header = 'header' in q && typeof q.header === 'string' ? q.header : '';
    const options = 'options' in q && Array.isArray(q.options) ? q.options.flatMap((o: unknown) => (typeof o === 'object' && o !== null && 'label' in o && typeof o.label === 'string' ? [{ label: o.label, description: 'description' in o && typeof o.description === 'string' ? o.description : '' }] : [])) : [];
    return question ? [{ question, header, options, multiSelect: 'multiSelect' in q && q.multiSelect === true }] : [];
  });
}

/** Text that grew in one batch is one event: each run of pieces of the same part, joined. */
export function joinText(events: readonly EventBody[]): EventBody[] {
  const out: EventBody[] = [];
  for (const e of events) {
    const last = out.at(-1);
    if ((e.kind === 'text' || e.kind === 'thinking') && last?.kind === e.kind && last.turn === e.turn && last.block === e.block) out[out.length - 1] = { ...last, delta: last.delta + e.delta };
    else out.push(e);
  }
  return out;
}

export class ConversationRun {
  private session: Session | undefined;
  private inbox: Inbox | undefined;
  private tools: { close(): Promise<void> } | undefined;
  private reader: TurnReader | undefined;
  /** The running turn's limits, and what it has taken of them. */
  private meter: TurnMeter | undefined;
  /** Tool calls the running turn has made. */
  private calls = 0;
  private startedAt = 0;
  private model: string;
  private mode: ConversationMode;
  /** The model Claude Code named when the session started, for a conversation that named none. */
  private ran = '';
  /** Claude Code's running cost for this session, before the turn now running. */
  private cost = 0;
  private busy = false;
  /** The turn now running has said its first word. */
  private spoke = false;
  /** The person stopped the turn before its message reached Claude Code. */
  private halted = false;
  /** Why the hub stopped the running turn at its limit, once it has. */
  private cutOff: string | undefined;
  private pumping = false;
  private closed = false;
  private titled: boolean;
  private readonly asks = new Map<string, (a: Answer | undefined) => void>();
  private pending: EventBody[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deps: RunDeps,
    private row: ConversationRow,
  ) {
    this.model = row.model;
    this.mode = row.mode;
    this.titled = row.title !== '';
  }

  get id(): string {
    return this.row.id;
  }

  /** Whether a turn runs now. */
  get working(): boolean {
    return this.busy;
  }

  /** Takes the next waiting message into a turn, when none runs; false when it took none. */
  async pump(): Promise<boolean> {
    if (this.busy || this.pumping || this.closed) return false;
    this.pumping = true;
    try {
      const next = await takeNext(this.deps.ctx.db, this.id);
      if (!next) {
        this.armIdle();
        return false;
      }
      this.disarmIdle();
      this.busy = true;
      this.halted = false;
      this.spoke = false;
      this.deps.ctx.metrics.sproutQueueTime.record(Math.max(0, next.waited));
      const turn = `trn_${randomId()}`;
      const head: EventBody[] = [{ kind: 'sent', id: next.id, text: next.text, ...(next.page ? { page: next.page } : {}) }];
      if (!this.titled) {
        this.titled = true;
        head.push({ kind: 'titled', title: titleFrom(next.text) });
      }
      head.push({ kind: 'turn.started', turn, model: this.model || this.ran }, { kind: 'state', state: 'working' });
      await this.write(head);
      this.reader = new TurnReader(turn, this.cost);
      this.startedAt = performance.now();
      const allowed = await this.deps.allow();
      if ('refused' in allowed) {
        await this.fail(allowed.refused);
        return true;
      }
      this.meter = new TurnMeter(allowed, pricesOf(this.deps.ctx.config), this.model || this.ran);
      this.calls = 0;
      try {
        await this.open();
      } catch (err) {
        this.deps.ctx.log.error('sprout.start.failed', { conversationId: this.id, error: err });
        await this.fail(err instanceof Error ? err.message : String(err));
        return true;
      }
      if (this.halted) {
        await this.endTurn({ outcome: 'stopped' });
        this.rest();
        return true;
      }
      // How the acts that waited ended goes to Sprout with the person's own words, once.
      const told = await untoldActs(this.deps.ctx.db, this.id);
      this.inbox?.push(userMessage(withPage(told ? `${told}\n\n${next.text}` : next.text, next.page)));
      return true;
    } finally {
      this.pumping = false;
    }
  }

  /** The person stopped the turn: Claude Code ends it, and it reads as stopped. */
  async stop(): Promise<void> {
    if (!this.busy) return;
    this.reader?.stop();
    for (const resolve of this.asks.values()) resolve(undefined);
    // Before its message reaches Claude Code, the turn ends where it is.
    if (this.pumping) this.halted = true;
    else await this.session?.interrupt();
  }

  /** The person's answer to what Sprout waits on; false when it waits on no such thing. */
  answer(ask: string, a: Answer): boolean {
    const resolve = this.asks.get(ask);
    if (!resolve) return false;
    resolve(a);
    return true;
  }

  /** A model or a mode the person picked, already written as an event, for the running session. */
  async apply(change: { readonly model: string } | { readonly mode: ConversationMode }): Promise<void> {
    if ('model' in change) {
      this.model = change.model;
      await this.session?.setModel(change.model || undefined);
    } else {
      this.mode = change.mode;
      await this.session?.setPermissionMode(change.mode === 'plan' ? 'plan' : 'default');
    }
  }

  /** Lets the session go. A turn cut short by it reads as stopped, and its message can be sent again. */
  async close(why: string): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.disarmIdle();
    if (this.busy && this.reader) {
      this.reader.stop();
      await this.endTurn({ outcome: 'stopped', error: why });
    }
    await this.flush();
    await this.writes;
    this.drop();
    this.deps.closed(this.id);
  }

  private async open(): Promise<void> {
    if (this.session) return;
    const door = await this.deps.door(this.held);
    const inbox = new Inbox();
    try {
      this.session = await this.deps.start(inbox, {
        conversationId: this.id,
        model: this.model || undefined,
        resume: this.row.session_id ?? undefined,
        mode: this.mode,
        tools: door.servers,
        outside: door.outside,
        person: this.deps.person,
        canUseTool: this.canUseTool,
      });
    } catch (err) {
      await door.close();
      throw err;
    }
    this.inbox = inbox;
    this.tools = door;
    void this.listen(this.session);
  }

  private async listen(session: Session): Promise<void> {
    try {
      for await (const m of session) await this.read(m);
      if (this.busy && this.session === session) await this.fail('Claude Code ended before the turn did.');
    } catch (err) {
      this.deps.ctx.log.error('sprout.session.failed', { conversationId: this.id, error: err });
      if (this.session === session && this.busy) await this.fail(err instanceof Error ? err.message : String(err));
    } finally {
      if (this.session === session) this.drop();
    }
  }

  private async read(m: SDKMessage): Promise<void> {
    if (m.type === 'system' && m.subtype === 'init') {
      this.ran = m.model;
      if (m.session_id !== this.row.session_id) {
        await setSession(this.deps.ctx.db, this.id, m.session_id);
        this.row = { ...this.row, session_id: m.session_id };
      }
      return;
    }
    if (!this.reader) return;
    if (m.type === 'result') return this.finish(m);
    const events = this.reader.read(m);
    if (!this.spoke && events.some((e) => e.kind === 'text')) {
      this.spoke = true;
      this.deps.ctx.metrics.sproutFirstWord.record((performance.now() - this.startedAt) / 1000);
    }
    for (const e of events) {
      if (e.kind === 'tool.started') this.calls++;
      if (e.kind === 'tool.ended') this.deps.ctx.metrics.sproutTools.add(1, { outcome: e.error ? 'error' : 'ok' });
    }
    this.queue(events);
    this.meter?.read(m);
    if (this.meter?.runaway && !this.cutOff) await this.cut(this.meter);
  }

  /** The turn kept going past its limit: the hub stops it, and its end says why. */
  private async cut(meter: TurnMeter): Promise<void> {
    this.cutOff = meter.stopped(this.calls);
    this.deps.ctx.log.warn('sprout.turn.cut', { conversationId: this.id, limit: meter.reached, steps: meter.steps, costUsd: meter.cost });
    this.reader?.stop();
    for (const resolve of this.asks.values()) resolve(undefined);
    await this.session?.interrupt();
  }

  private async finish(r: SDKResultMessage): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    const t = reader.totals(r);
    this.cost = r.total_cost_usd;
    const error = this.cutOff ?? t.error;
    await this.endTurn({ outcome: t.outcome, tokens: t.tokens, costUsd: t.costUsd, ...(error !== undefined ? { error } : {}) });
    this.rest();
  }

  private async fail(error: string): Promise<void> {
    await this.endTurn({ outcome: 'failed', error });
    this.drop();
    this.rest();
  }

  /** Between turns: the session stays warm for a while, and the engine picks who runs next. */
  private rest(): void {
    if (this.closed) return;
    this.armIdle();
    this.deps.ended(this.id);
  }

  private async endTurn(end: { outcome: TurnOutcome; tokens?: Tokens; costUsd?: number; error?: string }): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    this.reader = undefined;
    // A limit counts only on a turn it cut short: one whose tools it refused, or that the hub stopped.
    const limit = end.outcome === 'failed' ? undefined : this.meter?.cut;
    // What the hub counted as the turn ran, to hold beside the cost Claude Code reports when it ends.
    const metered = this.meter?.cost;
    this.meter = undefined;
    this.cutOff = undefined;
    const tokens = end.tokens ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const costUsd = end.costUsd ?? 0;
    const ms = Math.round(performance.now() - this.startedAt);
    const model = this.model || this.ran || 'unknown';
    const { ctx } = this.deps;
    await this.flush();
    // A turn that left a card for the person's Send leaves the conversation waiting on them.
    const waits = end.outcome !== 'failed' && (await actsWaiting(ctx.db, this.id)) > 0;
    await this.write([
      { kind: 'turn.ended', turn: reader.turn, outcome: end.outcome, model, tokens, costUsd, ms, ...(end.error !== undefined ? { error: end.error } : {}), ...(limit ? { limit } : {}) },
      { kind: 'state', state: end.outcome === 'failed' ? 'failed' : waits ? 'waiting' : 'done' },
    ]);
    await recordTurn(ctx.db, { orgId: this.row.org_id, userId: this.row.user_id, conversationId: this.id, model, outcome: end.outcome, tokens, costUsd, ...(limit ? { limit } : {}) });
    ctx.metrics.sproutTurns.add(1, { outcome: end.outcome, model });
    if (limit) ctx.metrics.sproutLimited.add(1, { limit });
    ctx.metrics.sproutTurnTime.record(ms / 1000, { outcome: end.outcome });
    if (costUsd > 0) ctx.metrics.sproutCost.add(costUsd, { model });
    for (const [direction, n] of [['input', tokens.input], ['output', tokens.output], ['cache_read', tokens.cacheRead], ['cache_write', tokens.cacheWrite]] as const) if (n > 0) ctx.metrics.aiTokens.add(n, { model, direction });
    ctx.log.info('sprout.turn', { conversationId: this.id, userId: this.row.user_id, outcome: end.outcome, model, ms, costUsd, input: tokens.input, output: tokens.output, ...(metered !== undefined ? { meteredUsd: Number(metered.toFixed(6)) } : {}), ...(limit ? { limit } : {}), ...(end.error !== undefined ? { error: end.error } : {}) });
    this.busy = false;
  }

  private readonly canUseTool: CanUseTool = async (name, input, { signal, toolUseID }): Promise<PermissionResult> => {
    // Past a limit no tool runs: Sprout is told to stop and say what it did.
    if (this.meter?.reached) return { behavior: 'deny', message: this.meter.refuse() };
    if (name === 'AskUserQuestion') {
      const answer = await this.ask(toolUseID, { kind: 'question', questions: questionsOf(input) }, signal);
      if (!answer) return { behavior: 'deny', message: 'The person did not answer.' };
      return { behavior: 'allow', updatedInput: { ...input, answers: answer.answers ?? {}, ...(answer.note ? { response: answer.note } : {}) } };
    }
    if (name === 'ExitPlanMode') {
      const plan = typeof input['plan'] === 'string' ? input['plan'] : '';
      const answer = await this.ask(toolUseID, { kind: 'plan', plan }, signal);
      if (!answer?.allow) return { behavior: 'deny', message: answer?.note ? `The person wants the plan changed: ${answer.note}` : 'The person did not take the plan.' };
      this.mode = 'default';
      await this.write([{ kind: 'mode', mode: 'default' }]);
      return { behavior: 'allow', updatedInput: input };
    }
    return { behavior: 'allow', updatedInput: input };
  };

  /** A call was kept for the person's Send: its card goes into the conversation where the turn stands. */
  private readonly held: Held = async (e) => {
    await this.flush();
    await this.write([{ kind: 'act.held', turn: this.reader?.turn ?? '', ...e }]);
  };

  private async ask(id: string, body: Ask, signal: AbortSignal): Promise<Answer | undefined> {
    const turn = this.reader?.turn ?? '';
    await this.flush();
    await this.write([{ kind: 'ask', ask: id, turn, body }, { kind: 'state', state: 'waiting' }]);
    const answer = await new Promise<Answer | undefined>((resolve) => {
      this.asks.set(id, resolve);
      signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    this.asks.delete(id);
    await this.write([...(answer ? [{ kind: 'ask.answered', ask: id, answer } as const] : []), { kind: 'state', state: 'working' }]);
    return answer;
  }

  private queue(events: readonly EventBody[]): void {
    if (events.length === 0) return;
    this.pending.push(...events);
    if (events.some((e) => e.kind !== 'text' && e.kind !== 'thinking')) void this.flush();
    else this.flushTimer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  private flush(): Promise<unknown> {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    const batch = joinText(this.pending);
    this.pending = [];
    return batch.length ? this.write(batch) : this.writes;
  }

  /** Writes in order: each batch after the one before it. */
  private write(bodies: readonly EventBody[]): Promise<unknown> {
    this.writes = this.writes.then(() => append(this.deps.ctx.db, this.id, bodies)).catch((err: unknown) => this.deps.ctx.log.error('sprout.write.failed', { conversationId: this.id, error: err }));
    return this.writes;
  }

  private drop(): void {
    for (const resolve of this.asks.values()) resolve(undefined);
    this.asks.clear();
    this.inbox?.end();
    this.session?.close();
    void this.tools?.close();
    this.session = this.inbox = this.tools = undefined;
  }

  private armIdle(): void {
    this.disarmIdle();
    this.idleTimer = setTimeout(() => void this.close('idle'), IDLE_MS);
  }

  private disarmIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }
}
