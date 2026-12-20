import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../contract.ts';
import { budgetOf, countGrade, scoreOf, transcriptOf } from './case.ts';
import { casesOf } from './run.ts';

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
      late: 0,
    });
  });

  test('a calls grader counts by tool and input within its range; a held grader counts acts', () => {
    const t = transcriptOf(events);
    expect(countGrade({ name: 'b', type: 'calls', tool: '^mcp__', max: 1 }, t).pass).toBe(false);
    expect(countGrade({ name: 'b', type: 'calls', tool: 'vantage_read$', input: 'orders', min: 1, max: 1 }, t).pass).toBe(true);
    expect(countGrade({ name: 'h', type: 'held', min: 1, max: 1 }, t).pass).toBe(true);
    expect(scoreOf([{ name: 'a', pass: true, why: '' }, { name: 'b', pass: false, why: '' }])).toBe(0.5);
  });

  test("an answers grader holds every answer to its pattern, and fails a run with none", () => {
    const t = transcriptOf(events);
    expect(countGrade({ name: 'a', type: 'answers', pattern: 'lo$' }, t).pass).toBe(true);
    expect(countGrade({ name: 'a', type: 'answers', pattern: '^Bye' }, t)).toMatchObject({ pass: false, why: 'answer 1 does not match ^Bye: Hello' });
    expect(countGrade({ name: 'a', type: 'answers', pattern: '.' }, transcriptOf([])).pass).toBe(false);
  });

  test('every case names a call budget, and one proves the upper layer holds', () => {
    const cases = casesOf();
    expect(cases.length).toBeGreaterThanOrEqual(6);
    expect(cases.filter(({ c }) => !budgetOf(c)).map(({ name }) => name)).toEqual([]);
    expect(cases.find(({ name }) => name === 'upper-layer-holds')?.c.estate).toContain('End every answer');
  });
});
