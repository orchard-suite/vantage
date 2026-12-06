import { describe, expect, test } from 'bun:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { AppContext } from '../context.ts';
import { testContext, testUser } from '../testing.ts';
import { keepAct } from './acts.ts';
import type { ConversationEvent } from './contract.ts';
import type { TurnBudget } from './meter.ts';
import { ConversationRun, type Held } from './run.ts';
import { createConversation, enqueue, eventsAfter, ownConversation, type ConversationRow, type Owner } from './store.ts';
import { answer, blockStart, done, FakeClaude, failed, messageStart, TEST_SESSION, textDelta, thinkingDelta, toolCall, toolResult, until, type Step } from './testing.ts';

interface Rig {
  readonly ctx: AppContext;
  readonly owner: Owner;
  readonly row: ConversationRow;
  readonly run: ConversationRun;
  readonly claude: FakeClaude;
  readonly doors: { opened: number; closed: number };
  /** How a tool behind the door tells the run it kept a call for the person's Send. */
  readonly told: { held?: Held };
  readonly closed: string[];
  /** The conversation's events, without the place and time. */
  events(): Promise<Record<string, unknown>[]>;
  /** Waits for the conversation's events to reach a state. */
  until(ok: (events: readonly ConversationEvent[]) => boolean): Promise<ConversationEvent[]>;
}

/** A turn's limits far above anything a test's script spends. */
const ROOMY: TurnBudget = { steps: 40, usd: 2, from: 'cost' };

async function rig(steps: Step[], opts: { mode?: 'plan'; refuse?: string; hold?: Promise<void>; budget?: TurnBudget } = {}): Promise<Rig> {
  const ctx = await testContext();
  const { principal } = await testUser(ctx, 'ana');
  const owner = { orgId: principal.orgId, userId: principal.userId };
  const created = await createConversation(ctx.db, owner, '');
  if (opts.mode) await ctx.db.query("update sprout_conversations set mode = 'plan' where id = $1", [created.id]);
  const row = await ownConversation(ctx.db, owner, created.id);
  const claude = new FakeClaude(steps);
  const doors = { opened: 0, closed: 0 };
  const told: Rig['told'] = {};
  const closed: string[] = [];
  // With no engine above it, a run takes its own next message when a turn ends.
  const run: ConversationRun = new ConversationRun(
    {
      ctx,
      door: async (held) => {
        doors.opened++;
        told.held = held;
        return { servers: { vantage: new McpServer({ name: 'test', version: '0' }) }, close: async () => void doors.closed++ };
      },
      person: 'Ana',
      start: claude.start,
      allow: async () => {
        await opts.hold;
        return opts.refuse ? { refused: opts.refuse } : (opts.budget ?? ROOMY);
      },
      closed: (id) => void closed.push(id),
      ended: () => void run.pump(),
    },
    row,
  );
  const all = (): Promise<ConversationEvent[]> => eventsAfter(ctx.db, row.id, 0, 1000);
  return {
    ctx,
    owner,
    row,
    run,
    claude,
    doors,
    told,
    closed,
    events: async () => (await all()).map(({ seq: _s, at: _a, ...body }) => body),
    until: (ok) => until(all, ok),
  };
}

const ended = (n: number) => (es: readonly ConversationEvent[]) => es.filter((e) => e.kind === 'turn.ended').length >= n;
const kinds = (es: readonly Record<string, unknown>[]): unknown[] => es.map((e) => e['kind']);

describe('a conversation running a turn', () => {
  test("writes what the person sent, Claude Code's thinking, text, and tool calls in order, and the turn's cost", async () => {
    const r = await rig([
      async ({ say }) => {
        say(messageStart());
        say(blockStart(0, 'thinking'));
        say(thinkingDelta(0, 'Look'));
        say(thinkingDelta(0, 'ing'));
        say(blockStart(1, 'text'));
        say(textDelta(1, 'Hel'));
        say(textDelta(1, 'lo'));
        say(toolCall('c1', 'mcp__vantage__vantage_find', { q: 'orders' }));
        say(toolResult('c1', 'found'));
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Done'));
        say(done(0.01, 100, 20));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Find the orders', { href: '/w/shop', title: 'Shop' });
    await r.run.pump();
    await r.until(ended(1));
    const es = await r.events();
    const turn = es.find((e) => e['kind'] === 'turn.started')!['turn'];
    expect(es.slice(1)).toEqual([
      { kind: 'sent', id: es[0]!['id'], text: 'Find the orders', page: { href: '/w/shop', title: 'Shop' } },
      { kind: 'titled', title: 'Find the orders' },
      { kind: 'turn.started', turn, model: '' },
      { kind: 'state', state: 'working' },
      { kind: 'thinking', turn, block: 0, delta: 'Looking' },
      { kind: 'text', turn, block: 1, delta: 'Hello' },
      { kind: 'tool.started', turn, call: 'c1', name: 'mcp__vantage__vantage_find', input: { q: 'orders' } },
      { kind: 'tool.ended', call: 'c1', output: 'found', error: false },
      { kind: 'text', turn, block: 2, delta: 'Done' },
      { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-test', tokens: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, ms: expect.any(Number) },
      { kind: 'state', state: 'done' },
    ]);
    // Claude Code reads the page the person was on with their words.
    expect(r.claude.received[0]).toContain('Find the orders');
    expect(r.claude.received[0]).toContain('/w/shop');
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).session_id).toBe(TEST_SESSION);
    const used = await r.ctx.db.query<{ cost_usd: string | number; input_tokens: number; outcome: string }>('select cost_usd, input_tokens, outcome from sprout_turns where conversation_id = $1', [r.row.id]);
    expect(used.map((u) => ({ ...u, cost_usd: Number(u.cost_usd) }))).toEqual([{ cost_usd: 0.01, input_tokens: 100, outcome: 'done' }]);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a message sent while a turn runs waits, then runs in the same session; each turn costs only its own share', async () => {
    const r = await rig([async ({ say }) => say(done(0.01)), async ({ say }) => say(done(0.035))]);
    await enqueue(r.ctx.db, r.row.id, 'one', undefined);
    await enqueue(r.ctx.db, r.row.id, 'two', undefined);
    await r.run.pump();
    const es = await r.until(ended(2));
    expect(es.filter((e) => e.kind === 'turn.ended').map((e) => (e.kind === 'turn.ended' ? e.costUsd : 0))).toEqual([0.01, 0.025]);
    expect(r.claude.starts.length).toBe(1);
    expect(r.claude.received.length).toBe(2);
    // Only the first message names the conversation.
    expect(es.filter((e) => e.kind === 'titled').length).toBe(1);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a question waits for the person; their answer goes back to Claude Code, and the conversation shows it waiting meanwhile', async () => {
    let got: PermissionResult | null | undefined;
    const questions = [{ question: 'Which shop?', header: 'Shop', options: [{ label: 'North', description: 'the north one' }], multiSelect: false }];
    const r = await rig([
      async ({ say, ask }) => {
        say(toolCall('a1', 'AskUserQuestion', { questions }));
        got = await ask('AskUserQuestion', 'a1', { questions });
        say(toolResult('a1', 'answered'));
        say(done(0.01));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Help', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'ask'));
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('waiting');
    expect(r.run.answer('nope', { answers: {} })).toBe(false);
    expect(r.run.answer('a1', { answers: { 'Which shop?': 'North' }, note: 'the big one' })).toBe(true);
    await r.until(ended(1));
    expect(got).toEqual({ behavior: 'allow', updatedInput: { questions, answers: { 'Which shop?': 'North' }, response: 'the big one' } });
    const es = await r.events();
    const at = kinds(es).indexOf('ask');
    expect(kinds(es).slice(at, at + 4)).toEqual(['ask', 'state', 'ask.answered', 'state']);
    expect(es[at]).toMatchObject({ kind: 'ask', ask: 'a1', body: { kind: 'question', questions } });
    // The ask is not drawn as a tool call too.
    expect(kinds(es)).not.toContain('tool.started');
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a plan waits for a yes: a no with a note goes back as the change asked for; a yes leaves plan mode', async () => {
    const answers: (PermissionResult | null)[] = [];
    const r = await rig(
      [
        async ({ say, ask }) => {
          answers.push(await ask('ExitPlanMode', 'p1', { plan: '1. Draw it' }));
          answers.push(await ask('ExitPlanMode', 'p2', { plan: '1. Draw it bigger' }));
          say(done(0.01));
        },
      ],
      { mode: 'plan' },
    );
    await enqueue(r.ctx.db, r.row.id, 'Plan a diagram', undefined);
    await r.run.pump();
    expect(r.claude.starts[0]!.mode).toBe('plan');
    await r.until((es) => es.some((e) => e.kind === 'ask' && e.ask === 'p1'));
    r.run.answer('p1', { allow: false, note: 'make it bigger' });
    await r.until((es) => es.some((e) => e.kind === 'ask' && e.ask === 'p2'));
    r.run.answer('p2', { allow: true });
    await r.until(ended(1));
    expect(answers).toEqual([
      { behavior: 'deny', message: 'The person wants the plan changed: make it bigger' },
      { behavior: 'allow', updatedInput: { plan: '1. Draw it bigger' } },
    ]);
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).mode).toBe('default');
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a stop interrupts Claude Code and the turn reads as stopped, not failed; an open ask is let go', async () => {
    let asked: PermissionResult | null | undefined;
    const r = await rig([
      async ({ say, ask, stopped }) => {
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Working'));
        asked = await ask('AskUserQuestion', 'a1', { questions: [] });
        await stopped;
        say(failed(0.002, ['interrupted']));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'ask'));
    await r.run.stop();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped', costUsd: 0.002 });
    expect(asked).toEqual({ behavior: 'deny', message: 'The person did not answer.' });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('done');
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a stop before the message reaches Claude Code ends the turn as stopped, and Claude Code never reads it', async () => {
    let release = (): void => undefined;
    const r = await rig([async ({ say }) => say(done(0.01))], { hold: new Promise((resolve) => (release = resolve)) });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    const pumped = r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'turn.started'));
    await r.run.stop();
    release();
    await pumped;
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped' });
    expect(r.claude.received).toEqual([]);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a turn Claude Code cannot start fails with the reason, and the door it opened is closed', async () => {
    const r = await rig([]);
    r.claude.failStart = 'no credential';
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'failed', error: 'no credential' });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('failed');
    expect(r.doors).toEqual({ opened: 1, closed: 1 });
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a person over their limit is told why, and Claude Code never starts', async () => {
    const r = await rig([], { refuse: 'You have used your tokens for today.' });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'failed', error: 'You have used your tokens for today.' });
    expect(r.claude.starts.length).toBe(0);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a model or a mode the person picks reaches the running session', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until(ended(1));
    await r.run.apply({ model: 'claude-other' });
    await r.run.apply({ mode: 'plan' });
    expect(r.claude.models).toEqual(['claude-other']);
    expect(r.claude.modes).toEqual(['plan']);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test("a call kept for the person's Send shows as a card where the turn stands, leaves the conversation waiting, and Sprout hears how it ended with their next message", async () => {
    const box: { r?: Rig } = {};
    const body = { title: 'Publish the shop map', to: [], lines: ['It goes to the wiki, for people in the organization.'] };
    let act = '';
    const r = (box.r = await rig([
      async ({ say }) => {
        const me = box.r!;
        say(toolCall('c1', 'mcp__vantage__vantage_publish', { workspace: 'shop', publication: 'map' }));
        // The door keeps the call and tells the run, as the hub's own tools do.
        const kept = await keepAct(me.ctx.db, { conversationId: me.row.id, ...me.owner }, { via: 'hub', tool: 'vantage_publish', args: { workspace: 'shop', publication: 'map' }, body });
        act = kept === 'full' ? '' : kept.id;
        await me.told.held!({ act, tool: 'vantage_publish', body });
        say(toolResult('c1', 'It waits.'));
        say(done(0.01));
      },
      async ({ say }) => say(done(0.02)),
    ]));
    await enqueue(r.ctx.db, r.row.id, 'Publish the map', undefined);
    await r.run.pump();
    await r.until(ended(1));
    const es = await r.events();
    const turn = es.find((e) => e['kind'] === 'turn.started')!['turn'];
    expect(es.slice(4)).toEqual([
      { kind: 'state', state: 'working' },
      { kind: 'tool.started', turn, call: 'c1', name: 'mcp__vantage__vantage_publish', input: { workspace: 'shop', publication: 'map' } },
      { kind: 'act.held', turn, act, tool: 'vantage_publish', body },
      { kind: 'tool.ended', call: 'c1', output: 'It waits.', error: false },
      expect.objectContaining({ kind: 'turn.ended', outcome: 'done' }),
      { kind: 'state', state: 'waiting' },
    ]);
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('waiting');

    // The person cancels it, then writes again: Sprout reads what became of it before their words, once.
    await r.ctx.db.query("update sprout_acts set state = 'cancelled' where id = $1", [act]);
    await enqueue(r.ctx.db, r.row.id, 'What now?', { href: '/w/shop', title: 'Shop' });
    await r.run.pump();
    await r.until(ended(2));
    expect(r.claude.received[1]).toBe('[On the page "Shop" (/w/shop)]\n\n[Since your last turn, of the acts that waited for the person\'s Send:\n- "Publish the shop map": the person cancelled it. It did not go. Do not make it again unless they ask.]\n\nWhat now?');
    expect((await r.events()).at(-1)).toEqual({ kind: 'state', state: 'done' });
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a turn past its step limit has its tools refused, sums up, and ends done with the limit named', async () => {
    const asked: (PermissionResult | null)[] = [];
    const r: Rig = await rig(
      [
        async ({ say, ask }) => {
          for (const call of ['c1', 'c2', 'c3']) {
            say(toolCall(call, 'mcp__vantage__vantage_find', { q: call }));
            await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === call));
            asked.push(await ask('mcp__vantage__vantage_find', call, { q: call }));
          }
          say(blockStart(0, 'text'));
          say(textDelta(0, 'I read two things.'));
          say(done(0.01));
        },
      ],
      { budget: { steps: 2, usd: 2, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(asked.map((a) => a?.behavior)).toEqual(['allow', 'allow', 'deny']);
    expect(asked[2]).toMatchObject({ message: expect.stringContaining('This turn reached its limit of 2 steps. Call no more tools in this turn.') });
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done', limit: 'steps' });
    expect(es.find((e) => e.kind === 'turn.ended')).not.toHaveProperty('error');
    expect((await r.ctx.db.query<{ limit_hit: string | null }>('select limit_hit from sprout_turns where conversation_id = $1', [r.row.id]))).toEqual([{ limit_hit: 'steps' }]);
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test("a turn that costs its limit, by the tokens its answers report, has its tools refused; a subagent's answers cost too", async () => {
    const asked: (PermissionResult | null)[] = [];
    const call = (id: string) => ({ id, name: 'mcp__vantage__vantage_find', input: {} });
    const r: Rig = await rig(
      [
        async ({ say, ask }) => {
          // A model with no price counts at the dearest: $10 for a million tokens in.
          say(answer('m1', 40_000, 0, call('c1')));
          await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === 'c1'));
          asked.push(await ask('mcp__vantage__vantage_find', 'c1', {}));
          say(answer('s1', 30_000, 0, undefined, 'c1'));
          say(answer('m2', 35_000, 0, call('c2')));
          await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === 'c2'));
          asked.push(await ask('mcp__vantage__vantage_find', 'c2', {}));
          say(done(0.9));
        },
      ],
      { budget: { steps: 40, usd: 1, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(asked.map((a) => a?.behavior)).toEqual(['allow', 'deny']);
    expect(asked[1]).toMatchObject({ message: expect.stringContaining('This turn reached its cost limit of $1.00.') });
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done', limit: 'cost', costUsd: 0.9 });
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a turn that keeps going past its limit is stopped by the hub, and its end says why', async () => {
    const r = await rig(
      [
        async ({ say, stopped }) => {
          // Tools that need no leave never ask, so nothing refuses them.
          for (let i = 1; i <= 6; i++) say(toolCall(`c${i}`, 'Read', {}));
          await stopped;
          say(failed(0.02, ['interrupted']));
        },
      ],
      { budget: { steps: 1, usd: 2, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({
      outcome: 'stopped',
      limit: 'steps',
      error: 'This turn reached its limit of 1 step. Sprout was stopped before it summed up. It made 6 tool calls. Send a message to go on.',
    });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('done');
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('a turn that reaches a limit with its last answer, and is refused nothing, is not marked', async () => {
    const r = await rig([async ({ say }) => {
      say(answer('m1', 110_000, 0));
      say(done(1.1));
    }], { budget: { steps: 40, usd: 1, from: 'cost' } });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).not.toHaveProperty('limit');
    await r.run.close('test');
    await r.ctx.db.close();
  });

  test('closing mid-turn ends the turn as stopped with the reason, lets the session go, and gives up the lease', async () => {
    const r = await rig([async ({ stopped }) => stopped]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await until(
      async () => r.claude.received.length,
      (n) => n === 1,
    );
    await r.run.close('The hub restarted while this turn ran. Send it again.');
    const es = await r.events();
    expect(es.find((e) => e['kind'] === 'turn.ended')).toMatchObject({ outcome: 'stopped', error: 'The hub restarted while this turn ran. Send it again.' });
    expect(r.claude.closes).toBe(1);
    expect(r.doors.closed).toBe(1);
    expect(r.closed).toEqual([r.row.id]);
    await r.ctx.db.close();
  });
});
