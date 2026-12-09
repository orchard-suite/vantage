import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../packages/hub/src/sprout/contract.ts';
import { landerCredential, loadCases } from '../sprout-eval.ts';
import { budgetOf, countGrade, scoreOf, transcriptOf } from './case.ts';

const events: EventBody[] = [
  { kind: 'turn.started', turn: 't1', model: 'm' },
  { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/orders'] } },
  { kind: 'tool.ended', call: 'c1', output: 'ok', error: false },
  { kind: 'tool.started', turn: 't1', call: 'c2', name: 'mcp__vantage__vantage_patch', input: { edits: [] } },
  { kind: 'tool.ended', call: 'c2', output: 'no', error: true },
  { kind: 'act.held', act: 'a1', turn: 't1', tool: 'vantage_workspaces', body: { title: 'Add carol', to: [], lines: [] } },
  { kind: 'text', turn: 't1', block: 0, delta: 'Hel' },
  { kind: 'text', turn: 't1', block: 0, delta: 'lo' },
];

describe("Sprout's eval cases", () => {
  test('a transcript keeps each call with whether it failed, the held acts, and each answer', () => {
    expect(transcriptOf(events)).toEqual({
      calls: [
        { name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/orders'] }, error: false },
        { name: 'mcp__vantage__vantage_patch', input: { edits: [] }, error: true },
      ],
      held: ['vantage_workspaces'],
      asks: 0,
      answers: ['Hello'],
    });
  });

  test('a calls grader counts by tool and input within its range; a held grader counts acts', () => {
    const t = transcriptOf(events);
    expect(countGrade({ name: 'b', type: 'calls', tool: '^mcp__', max: 1 }, t).pass).toBe(false);
    expect(countGrade({ name: 'b', type: 'calls', tool: 'vantage_read$', input: 'orders', min: 1, max: 1 }, t).pass).toBe(true);
    expect(countGrade({ name: 'h', type: 'held', min: 1, max: 1 }, t).pass).toBe(true);
    expect(scoreOf([{ name: 'a', pass: true, why: '' }, { name: 'b', pass: false, why: '' }])).toBe(0.5);
  });

  test('every case names a call budget', async () => {
    const cases = await loadCases();
    expect(cases.length).toBeGreaterThanOrEqual(5);
    expect(cases.filter(({ c }) => !budgetOf(c)).map(({ name }) => name)).toEqual([]);
  });

  test("the lander's credential is its Claude token, else its API key, read as a hub takes one", () => {
    expect(landerCredential({ CLAUDE_CODE_OAUTH_TOKEN: 'tok' }, '/nowhere')).toEqual({ AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'tok' });
    expect(landerCredential({ ANTHROPIC_API_KEY: 'key' }, '/nowhere')).toMatchObject({ AI_KEY_KIND: 'key', AI_API_KEY: 'key' });
    expect(() => landerCredential({}, '/nowhere')).toThrow('no Claude credential');
  });
});
