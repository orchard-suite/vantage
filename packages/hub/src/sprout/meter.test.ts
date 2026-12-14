import { describe, expect, test } from 'bun:test';
import { priceTable } from '../revise/prices.ts';
import { GRACE_STEPS, HARD_COST, TurnMeter, type TurnBudget } from './meter.ts';
import { answer, answerDelta, answerStart, answerUsing, done, toolCall, toolResult } from './testing.ts';

// One price for every model: $10 for a million tokens in, $50 for a million out.
const prices = priceTable({ claude: { input: 10, output: 50 } });
const meter = (budget: Partial<TurnBudget> = {}): TurnMeter => new TurnMeter({ steps: 40, usd: 2, from: 'cost', ...budget }, prices, 'claude-test');

describe("a turn's steps", () => {
  test('a step is one answer in the turn\'s own loop, however many messages tell it', () => {
    const m = meter();
    m.read(answer('m1', 10, 0));
    m.read(answer('m1', 10, 5, { id: 'c1', name: 'Read', input: {} }));
    expect(m.steps).toBe(1);
    m.read(toolResult('c1', 'ok'));
    m.read(answer('m2', 10, 5));
    expect(m.steps).toBe(2);
  });

  test("a subagent's answers are not the turn's steps, and an answer with no id is a step of its own", () => {
    const m = meter();
    m.read(answer('s1', 10, 5, undefined, 'c1'));
    expect(m.steps).toBe(0);
    m.read(toolCall('c1', 'Read', {}));
    m.read(toolCall('c2', 'Read', {}));
    expect(m.steps).toBe(2);
  });

  test('a turn that moved to another copy counts on from what it had spent: its steps, its cost, and its tokens', () => {
    const before = { steps: 2, calls: 1, costUsd: 0.5, tokens: { input: 40_000, output: 2_000, cacheRead: 7, cacheWrite: 3 }, ms: 900 };
    const m = new TurnMeter({ steps: 3, usd: 2, from: 'cost' }, prices, 'claude-test', before);
    expect([m.steps, m.cost, m.reached]).toEqual([2, 0.5, undefined]);
    m.read(answer('m1', 100_000, 0));
    expect(m.steps).toBe(3);
    expect(m.cost).toBeCloseTo(1.5, 6);
    expect(m.tokens).toEqual({ input: 140_000, output: 2_000, cacheRead: 7, cacheWrite: 3 });
    m.read(answer('m2', 1, 1));
    expect(m.reached).toBe('steps');
  });

  test('the turn is past its limit at the first step over it, and the limit is steps', () => {
    const m = meter({ steps: 2 });
    m.read(answer('m1', 1, 1));
    m.read(answer('m2', 1, 1));
    expect(m.reached).toBeUndefined();
    m.read(answer('m3', 1, 1));
    expect(m.reached).toBe('steps');
  });
});

describe("a turn's cost", () => {
  test('is every answer\'s tokens at the model\'s price, counted once however often it is told', () => {
    const m = meter();
    m.read(answer('m1', 100_000, 0));
    m.read(answer('m1', 100_000, 2_000));
    expect(m.cost).toBeCloseTo(1.1, 6);
    m.read(answer('s1', 50_000, 0, undefined, 'c1'));
    expect(m.cost).toBeCloseTo(1.6, 6);
  });

  test('grows while an answer initiatives, before Claude Code reports the answer whole', () => {
    const m = meter({ usd: 1 });
    m.read(answerStart('m1', 50_000));
    expect(m.cost).toBeCloseTo(0.5, 6);
    m.read(answerDelta(4_000));
    expect(m.cost).toBeCloseTo(0.7, 6);
    expect(m.reached).toBeUndefined();
    m.read(answerDelta(12_000));
    expect(m.reached).toBe('cost');
    // The whole answer says the same again and adds nothing.
    m.read(answer('m1', 50_000, 12_000));
    expect(m.cost).toBeCloseTo(1.1, 6);
  });

  test("a subagent's initiative is counted beside the turn's own", () => {
    const m = meter();
    m.read(answerStart('m1', 10_000));
    m.read(answerStart('s1', 20_000, 'c1'));
    m.read(answerDelta(1_000, 'c1'));
    m.read(answerDelta(2_000));
    expect(m.cost).toBeCloseTo(0.1 + 0.2 + 0.05 + 0.1, 6);
  });

  test('what Claude Code caches for an hour is counted at that rate, as it bills it', () => {
    // A real turn on a model at $2 in and $10 out: 20 tokens in, 1,553 out, 166,101 read from the cache, 7,166 written for an hour.
    const list = new TurnMeter({ steps: 40, usd: 2, from: 'cost' }, priceTable(), 'claude-sonnet-5-5');
    list.read(answerUsing('m1', { input_tokens: 20, output_tokens: 1553, cache_read_input_tokens: 166_101, cache_creation_input_tokens: 7166, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 7166 } }, 'claude-sonnet-5-5'));
    expect(list.cost).toBeCloseTo(0.0608441, 6);
    // With no word on how long, a write is counted at the five-minute rate.
    const plain = new TurnMeter({ steps: 40, usd: 2, from: 'cost' }, priceTable(), 'claude-sonnet-5-5');
    plain.read(answerUsing('m1', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 1_000_000 }, 'claude-sonnet-5-5'));
    expect(plain.cost).toBeCloseTo(2.5, 6);
  });

  test("a turn's end, and messages that are not answers, cost nothing", () => {
    const m = meter();
    m.read(done(5, 1_000_000, 1_000_000));
    m.read(toolResult('c1', 'ok'));
    expect(m.cost).toBe(0);
    expect(m.steps).toBe(0);
  });

  test('the limit is named for where the money came from', () => {
    const own = meter({ usd: 0.5, from: 'allowance' });
    own.read(answer('m1', 50_000, 0));
    expect(own.reached).toBe('allowance');
    expect(own.refuse()).toStartWith("This turn reached the money left under the model's limits ($0.50). Call no more tools in this turn.");
    const cap = meter({ usd: 0.5 });
    cap.read(answer('m1', 50_000, 0));
    expect(cap.refuse()).toStartWith('This turn reached its cost limit of $0.50.');
  });
});

describe('a turn past its limit', () => {
  test('is cut short only once a tool is refused for it or the hub stops it', () => {
    const m = meter({ steps: 1 });
    m.read(answer('m1', 1, 1));
    m.read(answer('m2', 1, 1));
    expect(m.reached).toBe('steps');
    expect(m.cut).toBeUndefined();
    expect(m.refuse()).toBe('This turn reached its limit of 1 step. Call no more tools in this turn. Answer now, in a few lines: say what you did, what you found, and what is left to do. The person can send another message to go on.');
    expect(m.cut).toBe('steps');
  });

  test('has a few steps to sum up, then the hub must stop it', () => {
    const m = meter({ steps: 2 });
    for (let i = 1; i <= 3 + GRACE_STEPS; i++) m.read(answer(`m${i}`, 1, 1));
    expect(m.runaway).toBe(false);
    m.read(answer('last', 1, 1));
    expect(m.runaway).toBe(true);
    expect(m.stopped(7)).toBe('This turn reached its limit of 2 steps. Sprout was stopped before it summed up. It made 7 tool calls. Send a message to go on.');
    expect(m.cut).toBe('steps');
  });

  test('is stopped whatever it is doing once it costs far more than its limit', () => {
    const m = meter({ usd: 1 });
    m.read(answer('m1', 100_000, 0));
    expect(m.reached).toBe('cost');
    expect(m.runaway).toBe(false);
    m.read(answer('m2', 100_000 * (HARD_COST - 1), 0));
    expect(m.runaway).toBe(true);
  });

  test('a turn inside its limits is never refused or stopped', () => {
    const m = meter();
    m.read(answer('m1', 1_000, 100));
    expect(m.reached).toBeUndefined();
    expect(m.runaway).toBe(false);
    expect(m.cut).toBeUndefined();
  });
});
