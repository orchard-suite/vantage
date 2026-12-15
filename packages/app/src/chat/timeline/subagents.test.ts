// upstream: t3code packages/client-runtime/src/state/subagentDisplay.test.ts@04b3b6b2b9f200239a4b6a443add5031b71d4613
import { describe, expect, it } from 'bun:test';
import { subagentCardDetail, subagentCardPreview, subagentDetailPreview, subagentGroupTiming } from './subagents.ts';

describe('subagentDetailPreview', () => {

  it('cuts long previews without splitting a grapheme', () => {
    const preview = (prefix: string, grapheme: string) => subagentDetailPreview({ status: 'running', progress: `${prefix}${grapheme}${'x'.repeat(9)}` });
    expect(preview('a'.repeat(278), '🇺🇸')).toBe(`${'a'.repeat(278)}…`);
    expect(preview('a'.repeat(276), '👩‍💻')).toBe(`${'a'.repeat(276)}…`);
    expect(preview('a'.repeat(279), 'e\u0301')).toBe(`${'a'.repeat(279)}…`);
  });
});

describe('a group of subagents', () => {
  const agent = (status: 'running' | 'completed' | 'failed' | 'stopped', startedAt: string, completedAt: string | null) => ({ status, startedAt, completedAt });

  it('runs from the first start to the last end, and has no end while one still runs', () => {
    expect(subagentGroupTiming([agent('completed', '2026-01-05T09:00:00.000Z', '2026-01-05T09:00:20.000Z'), agent('failed', '2026-01-05T09:00:05.000Z', '2026-01-05T09:01:00.000Z')])).toEqual({ status: 'completed', startedAt: '2026-01-05T09:00:00.000Z', completedAt: '2026-01-05T09:01:00.000Z' });
    expect(subagentGroupTiming([agent('completed', '2026-01-05T09:00:00.000Z', '2026-01-05T09:00:20.000Z'), agent('running', '2026-01-05T09:00:05.000Z', null)]).completedAt).toBeNull();
  });

});

describe('subagent card text', () => {

  it('hides the placeholder a child task ends with', () => {
    const result = 'Child task ended with status completed';
    expect(subagentCardDetail(result)).toBeNull();
    expect(subagentCardPreview({ status: 'completed', result })).toBeNull();
  });
});
