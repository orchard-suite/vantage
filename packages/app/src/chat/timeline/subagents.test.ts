// upstream: t3code packages/client-runtime/src/state/subagentDisplay.test.ts@04b3b6b2b9f200239a4b6a443add5031b71d4613
import { describe, expect, it } from 'bun:test';
import { formatSubagentElapsed, subagentCardDetail, subagentCardPreview, subagentDetailPreview, subagentGroupSummary, subagentGroupTiming, summarizeSubagentStatuses } from './subagents.ts';

describe('subagentDetailPreview', () => {
  it('prefers progress for live work and results for settled work', () => {
    const details = { progress: 'Reading files', result: 'Found two\n  problems' };
    expect(subagentDetailPreview({ ...details, status: 'running' })).toBe('Reading files');
    expect(subagentDetailPreview({ ...details, status: 'completed' })).toBe('Found two problems');
    expect(subagentDetailPreview({ status: 'failed', progress: 'Last progress', result: ' ' })).toBe('Last progress');
    expect(subagentDetailPreview({ status: 'running' })).toBeNull();
  });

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

  it('says how many ran and how they stand', () => {
    expect(subagentGroupSummary([{ status: 'running' }, { status: 'completed' }])).toEqual({ label: 'Kicked off 2 subagents', active: true, failed: false });
    expect(subagentGroupSummary([{ status: 'failed' }])).toEqual({ label: 'Ran 1 subagent', active: false, failed: true });
    expect(summarizeSubagentStatuses(['running', 'completed', 'completed', 'stopped'])).toBe('1 working · 2 done · 1 stopped');
  });
});

describe('a subagent card', () => {
  it('reads its detail as one plain line', () => {
    expect(subagentCardDetail('- Read [the shop](https://example.com/shop) and `the till`\n- Done')).toBe('Read the shop and the till Done');
    expect(subagentCardDetail('Child task ended with status failed')).toBeNull();
  });

  it('counts how long it ran', () => {
    const start = '2026-01-05T09:00:00.000Z';
    expect(formatSubagentElapsed({ status: 'running', startedAt: start, completedAt: null }, Date.parse(start) + 42_000)).toBe('42s');
    expect(formatSubagentElapsed({ status: 'completed', startedAt: start, completedAt: '2026-01-05T09:03:05.000Z' }, 0)).toBe('3m 05s');
    expect(formatSubagentElapsed({ status: 'stopped', startedAt: start, completedAt: null }, 0)).toBeNull();
  });
});

describe('subagent card text', () => {
  it('drops Markdown syntax and keeps the words', () => {
    const result = 'Summary.\n\n## Follow-up\n**Result:** fixed *all* of `snake_case`\n- see [docs](https://example.com)';
    const text = 'Summary. Follow-up Result: fixed all of snake_case see docs';
    expect(subagentCardDetail(result)).toBe(text);
    expect(subagentCardPreview({ status: 'completed', result })).toBe(text);
    expect(subagentCardPreview({ status: 'running', progress: '_Reading_ files' })).toBe('Reading files');
  });

  it('keeps characters that are not Markdown syntax', () => {
    for (const literal of ['The parser treats # as a comment marker.', 'Issue #12: 2 * 3 * 4 = 24 and a*b*c', 'Matched src/**/*.ts and test/**/*.ts, then *.ts,*.js', 'Renamed my_var_name in __init__.py and _private_ones']) {
      expect(subagentCardDetail(literal)).toBe(literal);
      expect(subagentCardPreview({ status: 'completed', result: literal })).toBe(literal);
    }
    expect(subagentCardDetail('**Added** `__init__.py` under `src/**/*.ts`')).toBe('Added __init__.py under src/**/*.ts');
  });

  it('hides the placeholder a child task ends with', () => {
    const result = 'Child task ended with status completed';
    expect(subagentCardDetail(result)).toBeNull();
    expect(subagentCardPreview({ status: 'completed', result })).toBeNull();
  });
});
