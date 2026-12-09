/** A turn's tool calls by name, and the ones that failed, for the catalog's counts (ORC-0071 point 12). */
import { describe, expect, test } from 'bun:test';
import { ToolTally } from './tool-tally.ts';

describe('a tool tally', () => {
  test('counts each call under its tool, and a failure under the tool its call named', () => {
    const t = new ToolTally(2);
    t.started('c1', 'mcp__vantage__vantage_read');
    t.started('c2', 'WebSearch');
    t.started('c3', 'mcp__vantage__vantage_read');
    t.ended('c1', false);
    t.ended('c3', true);
    t.ended('c2', false);
    expect([t.calls, t.errors, t.outside]).toEqual([5, 1, true]);
    expect(t.byName()).toEqual({ mcp__vantage__vantage_read: { calls: 2, errors: 1 }, WebSearch: { calls: 1, errors: 0 } });
  });

  test('counts a failure whose start it never saw, under no tool', () => {
    const t = new ToolTally();
    t.ended('lost', true);
    expect([t.calls, t.errors, t.outside, t.byName()]).toEqual([0, 1, false, {}]);
  });
});
