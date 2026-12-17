/**
 * One conversation running on this copy of the hub, while it holds the conversation's
 * lease. It takes one waiting message at a time into a Claude Code session it keeps
 * open between turns, writes what the turn does as events, and answers the tools a
 * person answers (a question, a plan) by waiting for them. Every other tool runs
 * without asking (ORC-0063 point 10), until the turn reaches its limit of steps or
 * money (meter.ts). Text streams in small batches; every other event is written at
 * once and in order. It writes only while it holds the lease: once another copy has
 * the conversation it lets its session go and writes nothing more. A turn outlives
 * the copy (takeover.ts): a copy that stops hands its turn over, and a turn another
 * copy began is taken up here.
 */
import { pulseNow, sproutEvents } from '../day/pulse.ts';
import type { CanUseTool, PermissionMode, PermissionResult, SDKMessage, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { actsWaiting, untoldActs } from './acts.ts';
import { aboutText, untoldAbout } from './about.ts';
import { expandQuotesForModel, quotesToPlainText } from './quotes.ts';
import type { Answer, Ask, Background, ConversationMode, Effort, EventBody, Tokens, TurnOutcome } from './contract.ts';
import { pricesOf } from '../revise/prices.ts';
import { Inbox, userMessage } from './inbox.ts';
import { answerTool } from './tool-asks.ts';
import { attachmentBlocks, readKeepingPictures } from './attachments.ts';
import { titleFrom, type Person } from './instructions.ts';
import { personaChange } from './persona-follow.ts';
import { NO_TOKENS, spentOf, TurnMeter, type Spent } from './meter.ts';
import type { RunDeps } from './run-deps.ts';
import { awayAsk } from './background.ts';
import type { Door, Held, Session } from './session.ts';
import { noteSkillUse } from './skills/uses.ts';
import { append, clearSession, finishMessage, handMessage, holdsLease, keepSpent, LeaseLost, setSession, takeNext, type ConversationRow } from './store.ts';
import { didWork, HAND_MS, MAX_MOVES, resumeText, TOO_MANY_MOVES, turnSoFar } from './takeover.ts';
import { joinText, TurnReader } from './translate.ts';
import { keepTurn } from './usage.ts';
import { journalSproutTurn } from './journal-turn.ts';
import { ToolTally } from './tool-tally.ts';
import { sessionStart, type SessionStart } from './rewind.ts';
import { withPoints } from '../go/acts.ts';

/** Text waits this long for more before it is written, so a long answer is tens of events, not thousands. */
export const FLUSH_MS = 150;

export class ConversationRun {
  private session: Session | undefined;
  private inbox: Inbox | undefined;
  private tools: Door | undefined;
  private reader: TurnReader | undefined;
  /** The running turn's limits, and what it has taken of them. */
  private meter: TurnMeter | undefined;
  /** The budget the person set on the card of the turn under way, when they sent it to the background. */
  private card: Background | undefined;
  /** The running turn's tool calls, and how long its message waited for it, for its limits and the catalog's counts (ORC-0071 point 12). */
  private tally = new ToolTally();
  private waitedMs = 0;
  private startedAt = 0;
  private model: string;
  private mode: ConversationMode;
  private effort: Effort | null;
  /** The person as the session that runs now was told of them, with the persona it follows. */
  private person: Person | undefined;
  /** The person picked another persona: the next turn opens a session told of it. */
  private repersona = false;
  /** The model Claude Code named when the session started, for a conversation that named none. */
  private ran = '';
  /** The last turn, while it ended well and no other began: Claude Code's guess at the next message, which comes after the turn's end and outside its lease, is about it. */
  private done: string | undefined;
  /** Claude Code's running cost for this session, before the turn now running. */
  private cost = 0;
  /** Where the next session goes on from, when the person went back or forked; its first message clears it. */
  private from: SessionStart | undefined;
  private busy = false;
  private resumed = false;
  /** The turn now running has said its first word. */
  private spoke = false;
  /** The person stopped the turn before its message reached Claude Code. */
  private halted = false;
  /** Why the hub stopped the running turn at its limit, once it has. */
  private cutOff: string | undefined;
  private pumping = false;
  private closed = false;
  /** The queued message the running turn works on. */
  private message = '';
  /** What the running turn spent on the copies that ran it before, for a turn that moved here. */
  private before: Spent | undefined;
  /** The copy is stopping: the running turn is left for another copy, and no session stays warm. */
  private handing = false;
  private handTimer: ReturnType<typeof setTimeout> | undefined;
  /** Another copy has the conversation: nothing more is written. */
  private lost = false;
  private titled: boolean;
  private readonly asks = new Map<string, (a: Answer | undefined) => void>();
  private pending: EventBody[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private writes: Promise<unknown> = Promise.resolve();
  private leave: () => void = () => undefined;
  /** Settles when the run has let its session go. */
  private readonly gone = new Promise<void>((resolve) => (this.leave = resolve));

  constructor(
    private readonly deps: RunDeps,
    private row: ConversationRow,
  ) {
    this.model = row.model;
    this.mode = row.mode;
    this.effort = row.effort;
    this.titled = row.title !== '';
  }

  get id(): string {
    return this.row.id;
  }

  /** Whether a turn runs now. */
  get working(): boolean {
    return this.busy;
  }

  /** Whether the running turn waits on its person's answer. */
  get asking(): boolean {
    return this.asks.size > 0;
  }

  /** Takes the next message into a turn, when none runs: the one a turn another copy left had, or else the oldest that waits. False when it took none. */
  async pump(): Promise<boolean> {
    if (this.busy || this.pumping || this.closed || this.handing) return false;
    this.pumping = true;
    try {
      const { ctx } = this.deps;
      const next = await takeNext(ctx.db, this.id, this.deps.runner);
      if (!next) {
        // A copy that is stopping keeps no session warm.
        if (this.handing) void this.close();
        else this.armIdle();
        return false;
      }
      this.disarmIdle();
      this.busy = true;
      this.halted = false;
      this.spoke = false;
      this.message = next.id;
      const turn = next.turn;
      // A turn another copy began and left, when it got as far as writing its start.
      const begun = next.moves > 0 ? await turnSoFar(ctx.db, this.id, turn) : undefined;
      const moved = begun?.started ? begun : undefined;
      // The person cleared the session, went back, or forked: the warm session goes, and the next starts where they chose.
      if (!moved) await this.restart(next.fresh ? { point: null, fork: false } : await sessionStart(ctx.db, this.id));
      // A turn sent to the background runs in a process of its own, whose seat Graft holds to the card's budget; it goes when the turn ends.
      this.card = next.background ?? undefined;
      if (this.card && !moved) this.drop();
      // The person pressed Resume: Sprout is told what the turn the hub cut short had done.
      const cut = next.resumes !== null && !moved ? await turnSoFar(ctx.db, this.id, next.resumes) : undefined;
      // A conversation opened from a card: Sprout reads what the card showed once, before the first turn after it starts (VAN-5039).
      const about = moved ? undefined : await untoldAbout(ctx.db, this.id);
      const head: EventBody[] = [];
      if (!moved) {
        if (next.moves === 0) ctx.metrics.sproutQueueTime.record(Math.max(0, next.waited));
        head.push({ kind: 'sent', id: next.id, text: next.text, ...(next.scheduled ? { hub: true as const } : {}), ...(next.page ? { page: next.page } : {}), ...(next.fresh ? { fresh: true as const } : {}), ...(next.resumes !== null ? { resumes: next.resumes } : {}), ...(next.attachments.length ? { attachments: next.attachments } : {}), ...(next.points ? { points: next.points } : {}), ...(next.background ? { background: next.background } : {}) });
        if (!this.titled) {
          this.titled = true;
          head.push({ kind: 'titled', title: titleFrom(quotesToPlainText(next.text) || next.points?.subject || next.attachments.map((a) => a.name).join(', ')) });
        }
        head.push({ kind: 'turn.started', turn, model: this.model || this.ran });
      } else if (!next.handed) {
        // Its copy died. A call that never got its result is closed, and the conversation says the answer begins again.
        for (const c of moved.calls) if (!c.ended) head.push({ kind: 'tool.ended', call: c.call, output: 'The hub restarted before this call came back.', error: true });
        if (didWork(moved)) head.push({ kind: 'turn.moved', turn, why: 'lost' });
        ctx.metrics.sproutMoved.add(1, { why: 'lost' });
      }
      head.push({ kind: 'state', state: 'working' });
      await this.write(head);
      if (this.closed) return true;
      if (moved) ctx.log.info('sprout.turn.taken', { conversationId: this.id, turn, moves: next.moves, handed: next.handed });
      this.done = undefined;
      this.reader = new TurnReader(turn, this.cost, moved?.blocks ?? 0);
      this.startedAt = performance.now();
      this.before = moved ? (next.spent ?? undefined) : undefined;
      [this.tally, this.waitedMs] = [new ToolTally(this.before?.calls ?? 0), moved ? 0 : Math.round(Math.max(0, next.waited) * 1000)];
      if (next.moves > MAX_MOVES) {
        ctx.metrics.sproutCut.add(1);
        await this.fail(TOO_MANY_MOVES, true);
        return true;
      }
      const allowed = await this.deps.allow(this.card);
      if ('refused' in allowed) {
        await this.fail(allowed.refused);
        return true;
      }
      this.meter = new TurnMeter(allowed, pricesOf(ctx.config), this.model || this.ran, this.before);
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
      // The copy is stopping before the message reached Claude Code: the next copy begins the turn.
      if (this.handing) {
        await this.letGo();
        return true;
      }
      // How the acts that waited ended goes to Sprout with the person's own words, once; a quote of an answer goes as reference material bound to its comment; what a door handed in follows the words.
      const told = await untoldActs(ctx.db, this.id);
      const words = withPoints(expandQuotesForModel(next.text), next.points);
      const text = moved ? resumeText(words, next.handed, moved) : cut ? resumeText(words, false, cut) : words;
      const said = [about ? aboutText(about) : '', told ?? '', text].filter((x) => x).join('\n\n');
      // A turn handed over goes on in Sprout's own memory of it, files and all; any other message says where it was written from.
      const handed = moved !== undefined && next.handed;
      this.inbox?.push(userMessage(handed ? said : this.deps.words(said, next), handed ? [] : await attachmentBlocks(ctx.blob, this.id, next.attachments)));
      return true;
    } finally {
      this.pumping = false;
    }
  }

  /** The copy is stopping: the running turn stops here for another copy to go on with, and a session at rest is let go (VAN-5033 point 7). Claude Code keeps a turn's transcript as the turn ends, so the turn is ended first. Settles once this run is gone. */
  handOver(): Promise<void> {
    if (this.closed || this.handing) return this.gone;
    this.handing = true;
    // A turn still being taken is let go by `pump` when it sees this.
    if (this.pumping) return this.gone;
    if (!this.busy) return this.close();
    for (const resolve of this.asks.values()) resolve(undefined);
    // A turn that does not end in time is let go as it stands, and its answer begins again on the next copy.
    this.handTimer = setTimeout(() => void this.letGo(), this.deps.handMs ?? HAND_MS);
    void Promise.resolve(this.session?.interrupt()).catch(() => undefined);
    return this.gone;
  }

  /** Another copy has the conversation, or it is gone: the session is let go and nothing more is written. */
  abandon(): void {
    if (this.closed) return;
    this.closed = this.lost = true;
    this.disarmIdle();
    clearTimeout(this.flushTimer);
    clearTimeout(this.handTimer);
    this.pending = [];
    this.reader = this.meter = this.before = undefined;
    this.busy = false;
    this.drop();
    this.deps.closed(this.id);
    this.leave();
  }

  /** The person stopped the turn: Claude Code ends it, and it reads as stopped. A turn that works on the message `unless` names goes on. */
  async stop(unless?: string): Promise<void> {
    if (!this.busy || this.message === unless) return;
    this.reader?.stop();
    for (const resolve of this.asks.values()) resolve(undefined);
    // Before its message reaches Claude Code, the turn ends where it is.
    if (this.pumping) this.halted = true;
    else await this.session?.interrupt();
  }

  /** The person stopped a turn that did not end on Stop: Claude Code is let go, and the turn reads as stopped. */
  async forceStop(): Promise<void> {
    if (!this.busy || this.pumping || !this.reader) return;
    this.deps.ctx.log.warn('sprout.turn.forced', { conversationId: this.id, turn: this.reader.turn });
    this.drop();
    await this.endTurn({ outcome: 'stopped' });
    this.rest();
  }

  /** The person's answer to what Sprout waits on; false when it waits on no such thing. */
  answer(ask: string, a: Answer): boolean {
    const resolve = this.asks.get(ask);
    if (!resolve) return false;
    resolve(a);
    return true;
  }

  /** A model, a level, or a mode the person picked, already written as an event, for the running session. */
  async apply(change: { readonly model: string } | { readonly effort: Effort | null } | { readonly mode: ConversationMode } | { readonly persona: string }): Promise<void> {
    if ('persona' in change) {
      this.row = { ...this.row, persona: change.persona };
      this.repersona = true;
    } else if ('model' in change) {
      this.model = change.model;
      await this.session?.setModel(change.model || undefined);
    } else if ('effort' in change) {
      this.effort = change.effort;
      await this.session?.setEffort(change.effort);
    } else {
      this.mode = change.mode;
      await this.session?.setPermissionMode(change.mode === 'plan' ? 'plan' : 'default');
    }
  }

  /** Lets the session go. A turn that still runs is handed to another copy first. */
  async close(): Promise<void> {
    if (this.closed) return;
    if (this.busy) return this.handOver();
    this.closed = true;
    this.disarmIdle();
    await this.flush();
    await this.writes;
    this.drop();
    this.deps.closed(this.id);
    this.leave();
  }

  /** Lets the session go: the next turn begins a new one that sees nothing said before, or goes on from the point the person chose. */
  private async restart(start: SessionStart | undefined): Promise<void> {
    if (!start) return;
    this.drop();
    this.cost = 0;
    if (start.point !== null) return void (this.from = start);
    await clearSession(this.deps.ctx.db, this.id, this.deps.runner);
    this.row = { ...this.row, session_id: null };
  }

  private async open(): Promise<void> {
    // A new persona is read by a new session, which goes on from the same transcript: the one turn that reads no cache (VAN-5046 point 8).
    if (this.repersona) this.drop();
    if (this.session) return;
    this.repersona = false;
    const person = (this.person = await this.deps.person(this.row.persona));
    const change = personaChange(this.row.persona, person.layers);
    if (change) {
      this.row = { ...this.row, persona: change.persona };
      await this.write([change]);
    }
    const door = await this.deps.door(this.held);
    const inbox = new Inbox();
    try {
      this.session = await this.deps.start(inbox, {
        conversationId: this.id,
        model: this.model || undefined,
        resume: this.row.session_id ?? undefined,
        from: this.from,
        mode: this.mode,
        effort: this.effort ?? undefined,
        door,
        person,
        canUseTool: this.canUseTool,
        background: this.card,
      });
    } catch (err) {
      await door.close();
      throw err;
    }
    this.inbox = inbox;
    this.tools = door;
    this.resumed = this.row.session_id !== null;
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
      this.from = undefined;
      if (m.session_id !== this.row.session_id) {
        await setSession(this.deps.ctx.db, this.id, m.session_id, this.deps.runner);
        this.row = { ...this.row, session_id: m.session_id };
      }
      return;
    }
    if (m.type === 'prompt_suggestion') return void (this.done && m.suggestion.trim() && append(this.deps.ctx.db, this.id, [{ kind: 'suggestion', turn: this.done, text: m.suggestion.trim() }]).catch((err: unknown) => this.deps.ctx.log.error('sprout.suggestion.failed', { conversationId: this.id, error: err })));
    if (!this.reader) return;
    if (m.type === 'result') return this.finish(m);
    const events = await readKeepingPictures(this.deps.ctx, this.id, this.reader, m);
    if (!this.spoke && events.some((e) => e.kind === 'text')) {
      this.spoke = true;
      this.deps.ctx.metrics.sproutFirstWord.record((performance.now() - this.startedAt) / 1000);
    }
    for (const e of events) {
      if (e.kind === 'tool.started') (this.tally.started(e.call, e.name), noteSkillUse(this.deps.ctx, this.row, e));
      if (e.kind === 'tool.ended') (this.deps.ctx.metrics.sproutTools.add(1, { outcome: e.error ? 'error' : 'ok' }), this.tally.ended(e.call, e.error));
    }
    this.queue(events);
    this.meter?.read(m);
    // Each step, what the turn has spent is kept, so a copy that takes it up after this one dies holds it to the same limits.
    if (m.type === 'assistant' && m.parent_tool_use_id === null) void keepSpent(this.deps.ctx.db, this.id, this.deps.runner, this.message, this.spent()).catch((err: unknown) => this.deps.ctx.log.error('sprout.spent.failed', { conversationId: this.id, error: err }));
    if (this.meter?.runaway && !this.cutOff) await this.cut(this.meter);
  }

  /** What the running turn has taken of its limits, on every copy that ran it. */
  private spent(): Spent {
    return spentOf(this.meter, this.before, this.tally.calls, (this.before?.ms ?? 0) + Math.round(performance.now() - this.startedAt));
  }

  /** The turn kept going past its limit: the hub stops it, and its end says why. */
  private async cut(meter: TurnMeter): Promise<void> {
    this.cutOff = meter.stopped(this.tally.calls);
    this.deps.ctx.log.warn('sprout.turn.cut', { conversationId: this.id, limit: meter.reached, steps: meter.steps, costUsd: meter.cost });
    this.reader?.stop();
    for (const resolve of this.asks.values()) resolve(undefined);
    await this.session?.interrupt();
  }

  private async finish(r: SDKResultMessage): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    this.cost = r.total_cost_usd;
    // The copy is stopping and ended the turn's work here, unless the turn ended by itself first, or its person or a limit had stopped it.
    if (this.handing && !reader.halted && (r.subtype !== 'success' || r.is_error)) return this.hand(reader);
    const t = reader.totals(r);
    const error = this.cutOff ?? t.error;
    await this.endTurn({ outcome: t.outcome, tokens: t.tokens, costUsd: t.costUsd, ...(error !== undefined ? { error } : {}) });
    this.rest();
  }

  /** Leaves the turn to another copy with Claude Code's transcript of it kept: that it moved, and what it spent, are written together. */
  private async hand(reader: TurnReader): Promise<void> {
    clearTimeout(this.handTimer);
    const spent = this.spent();
    const message = this.message;
    this.reader = this.meter = undefined;
    await this.flush();
    if (await this.write([{ kind: 'turn.moved', turn: reader.turn, why: 'stopping' }], (tx) => handMessage(tx, message, spent))) {
      this.deps.ctx.metrics.sproutMoved.add(1, { why: 'stopping' });
      this.deps.ctx.log.info('sprout.turn.handed', { conversationId: this.id, turn: reader.turn, steps: spent.steps, costUsd: spent.costUsd });
    }
    this.busy = false;
    await this.close();
  }

  /** Leaves the turn as it stands: the next copy begins its answer again. */
  private async letGo(): Promise<void> {
    if (!this.busy || this.closed) return;
    clearTimeout(this.handTimer);
    this.deps.ctx.log.warn('sprout.turn.let_go', { conversationId: this.id, turn: this.reader?.turn });
    this.reader = this.meter = undefined;
    await this.flush();
    this.busy = false;
    await this.close();
  }

  /** The turn ends as failed; `resumable` when the hub cut it short and Resume can go on with it. */
  private async fail(error: string, resumable = false): Promise<void> {
    await this.endTurn({ outcome: 'failed', error, resumable });
    this.drop();
    this.rest();
  }

  /** Between turns: the process lives a short while for a quick reply, and the engine picks who runs next. */
  private rest(): void {
    if (this.closed) return;
    // A background turn's process, its seat, and its computer go with it.
    if (this.card) {
      this.card = undefined;
      this.drop();
    }
    // A copy that is stopping keeps no session warm.
    if (this.handing) return void this.close();
    this.armIdle();
    this.deps.ended(this.id);
  }

  private async endTurn(end: { outcome: TurnOutcome; tokens?: Tokens; costUsd?: number; error?: string; resumable?: boolean }): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    this.reader = undefined;
    this.done = end.outcome === 'done' ? reader.turn : undefined;
    // A limit counts only on a turn it cut short: one whose tools it refused, or that the hub stopped.
    const limit = end.outcome === 'failed' ? undefined : this.meter?.cut;
    // What the hub counted as the turn ran, to hold beside the cost Claude Code reports when it ends.
    const metered = this.meter?.cost;
    // A turn that moved here ends with what every copy spent on it.
    const before = this.before;
    this.meter = this.cutOff = this.before = undefined;
    clearTimeout(this.handTimer);
    const here = end.tokens ?? NO_TOKENS;
    const tokens = before ? { input: before.tokens.input + here.input, output: before.tokens.output + here.output, cacheRead: before.tokens.cacheRead + here.cacheRead, cacheWrite: before.tokens.cacheWrite + here.cacheWrite } : here;
    const costUsd = (before?.costUsd ?? 0) + (end.costUsd ?? 0);
    const ms = (before?.ms ?? 0) + Math.round(performance.now() - this.startedAt);
    const model = this.model || this.ran || 'unknown';
    const resumed = this.resumed;
    this.resumed = false;
    const { ctx } = this.deps;
    await this.flush();
    // A turn that left a card for the person's Send leaves the conversation waiting on them.
    const waits = end.outcome !== 'failed' && (await actsWaiting(ctx.db, this.id)) > 0;
    const message = this.message;
    // The turn's end and its message's are one write: a turn is never both ended and still to take up.
    const kept = await this.write(
      [
        { kind: 'turn.ended', turn: reader.turn, outcome: end.outcome, model, tokens, costUsd, ms, ...(end.error !== undefined ? { error: end.error } : {}), ...(limit ? { limit } : {}), ...(end.resumable ? { resumable: true as const } : {}), ...(reader.point ? { point: reader.point } : {}) },
        { kind: 'state', state: end.outcome === 'failed' ? 'failed' : waits ? 'waiting' : 'done' },
      ],
      (tx) => finishMessage(tx, message),
    );
    if (!kept) {
      this.busy = false;
      return;
    }
    await keepTurn(ctx, { orgId: this.row.org_id, userId: this.row.user_id, conversationId: this.id, model, outcome: end.outcome, tokens, costUsd, resumed, message, outside: this.tally.outside, tools: this.tally.calls, toolErrors: this.tally.errors, toolNames: this.tally.byName(), waitedMs: this.waitedMs, ms, ...(limit ? { limit } : {}), ...(this.person?.layers.persona ? { persona: this.person.layers.persona } : {}), ...(metered !== undefined ? { metered } : {}), ...(end.error !== undefined ? { error: end.error } : {}) });
    if (end.outcome === 'done') void journalSproutTurn(ctx, { orgId: this.row.org_id, userId: this.row.user_id, conversationId: this.id, turn: reader.turn, message });
    this.busy = false;
  }

  private readonly canUseTool: CanUseTool = async (name, input, { signal, toolUseID }): Promise<PermissionResult> => {
    // A copy that no longer has the conversation runs no tool for it.
    if (!(await holdsLease(this.deps.ctx.db, this.id, this.deps.runner).catch(() => true))) {
      this.abandon();
      return { behavior: 'deny', message: 'Another copy of the hub runs this conversation now.' };
    }
    // Past a limit no tool runs: Sprout is told to stop and say what it did.
    if (this.meter?.reached) return { behavior: 'deny', message: this.meter.refuse() };
    // A turn in the background never waits for its person: it ends with what it needs from them.
    const away = this.card ? awayAsk(name) : undefined;
    if (away) return { behavior: 'deny', message: away };
    const ask = (body: Ask): Promise<Answer | undefined> => this.ask(toolUseID, body, signal);
    const planTaken = async (): Promise<void> => void (await this.write([{ kind: 'mode', mode: (this.mode = 'default') }]));
    return (await this.tools?.web?.check(name, input)) ?? (await answerTool(name, input, { db: this.deps.ctx.db, orgId: this.row.org_id, ask, planTaken })) ?? { behavior: 'allow', updatedInput: input };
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

  /**
   * Writes in order, as the conversation's runner: each batch after the one
   * before it, with `also` in the same transaction. True once kept. A copy
   * that lost the lease keeps nothing and lets its session go.
   */
  private write(bodies: readonly EventBody[], also?: (tx: Db) => Promise<void>): Promise<boolean> {
    const kept = this.writes.then(async () => {
      if (this.lost) return false;
      try {
        const ctx = this.deps.ctx;
        // The hub's own sessions run no hooks: the hub counts their pulse with the events, in the same transaction.
        const pulse = async (tx: Db): Promise<void> => {
          await also?.(tx);
          await pulseNow(ctx, { orgId: this.row.org_id, userId: this.row.user_id }, { conversation: this.id }, sproutEvents(bodies), tx);
        };
        await append(ctx.db, this.id, bodies, { runner: this.deps.runner, also: pulse });
        return true;
      } catch (err) {
        if (err instanceof LeaseLost) {
          this.deps.ctx.log.warn('sprout.lease.lost', { conversationId: this.id });
          this.abandon();
        } else this.deps.ctx.log.error('sprout.write.failed', { conversationId: this.id, error: err });
        return false;
      }
    });
    this.writes = kept;
    return kept;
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
    this.idleTimer = setTimeout(() => void this.close(), this.deps.idleMs);
  }

  private disarmIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }
}
