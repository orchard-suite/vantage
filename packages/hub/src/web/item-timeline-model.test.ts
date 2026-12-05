import { describe, expect, test } from 'bun:test';
import { timelineModel, type TlRow } from './item-timeline-model.ts';
import type { TimelineEntry } from './item-timeline.ts';

const keys = { get: () => undefined };
const entry = (changes: TimelineEntry['changes']): TimelineEntry => ({ at: '2026-11-25T14:57:00Z', by: 'person', who: 'Avery Example', what: 'changed it in Jira', changes });
const ones = (rows: readonly TlRow[]) => rows.flatMap((r) => (r.kind === 'one' ? [r] : []));

describe('the timeline on an item page', () => {
  test("a change too long to keep says it changed, and a tracker's date reads as the day", () => {
    const [row] = ones(timelineModel([entry([{ field: 'Description' }, { field: 'Due date', from: '2026-12-02 00:00:00.0', to: '2026-12-03 00:00:00.0' }])], 0, keys).rows);
    expect(row?.changes).toEqual([
      { field: 'Description', changed: true },
      { field: 'Due date', from: '2026-12-02', to: { html: '2026-12-03' } },
    ]);
  });

  test('says how many of the oldest events it leaves out', () => {
    expect(timelineModel([entry([])], 12, keys).older).toBe(12);
    expect(timelineModel([entry([])], 0, keys).older).toBe(0);
  });

  test("reads newest first, folds an agent's wordless lines, and names the reader as you", () => {
    const me = 'owner@example.com';
    const at = (m: number): string => `2026-12-03T14:${String(m).padStart(2, '0')}:00Z`;
    const entries: TimelineEntry[] = [
      { at: at(34), by: 'person', who: me, what: 'created it', changes: [] },
      { at: at(35), by: 'agent', who: 'test', for: me, what: 'started working on it', changes: [] },
      { at: at(36), by: 'agent', who: 'test', for: me, what: 'started try 1', changes: [] },
      { at: at(50), by: 'agent', who: 'test', for: me, what: 'stopped working on it', changes: [] },
      { at: at(57), by: 'agent', who: 'helper', for: 'someone@example.com', what: 'added a note', changes: [], text: 'The run proved the new fields.' },
    ];
    const rows = timelineModel(entries, 0, keys, me).rows;
    expect(rows.map((r) => r.kind)).toEqual(['one', 'fold', 'one']);
    const fold = rows[1]!;
    expect(fold.kind === 'fold' ? fold.steps.map((s) => s.what.html) : []).toEqual(['started working on it', 'started try 1', 'stopped working on it']);
    const [helper, mine] = ones(rows);
    expect(helper?.text?.html).toContain('The run proved the new fields.');
    expect(helper?.forWhom).toBe('someone');
    expect(mine?.name).toBe('You');
  });
});
