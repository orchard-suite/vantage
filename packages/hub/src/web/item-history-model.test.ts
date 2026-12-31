import { describe, expect, test } from 'bun:test';
import { historyModel } from './item-history-model.ts';
import type { TimelineEntry } from './item-timeline.ts';

const keys = { get: () => undefined };
const at = (m: number): string => `2026-12-03T14:${String(m).padStart(2, '0')}:00Z`;

describe("an item's history", () => {
  test("a change too long to keep says it changed, and a tracker's date reads as the day", () => {
    const entry: TimelineEntry = { at: at(1), by: 'person', who: 'Avery Example', what: 'changed it in Jira', changes: [{ field: 'Description' }, { field: 'Due date', from: '2026-12-02 00:00:00.0', to: '2026-12-03 00:00:00.0' }] };
    expect(historyModel([entry], 12, keys)).toMatchObject({ total: 13, older: 12, rows: [{ more: ['Description changed', 'Due date: 2026-12-02 to 2026-12-03'] }] });
  });

  test("reads newest first, joins an agent's steps, names the reader as you, and never repeats a note's words", () => {
    const me = 'owner@example.com';
    const entries: TimelineEntry[] = [
      { at: at(34), position: 1, by: 'person', who: me, what: 'created it', changes: [] },
      { at: at(35), position: 2, by: 'agent', who: 'test', for: me, what: 'started working on it', changes: [] },
      { at: at(50), position: 3, by: 'agent', who: 'test', for: me, what: 'stopped working on it', changes: [{ field: 'Working on it', from: me, to: 'Nobody' }] },
      { at: at(57), position: 4, by: 'person', who: 'someone@example.com', what: 'added a note', changes: [], text: 'The run proved the new fields.' },
      { at: at(58), position: 5, by: 'person', who: 'someone@example.com', what: 'took a note back', changes: [], text: 'It was about another item.' },
    ];
    expect(historyModel(entries, 0, keys, { me, said: new Set([4]) }).rows.map((r) => [r.name, r.what, r.more])).toEqual([
      ['someone', 'took a note back', ['It was about another item.']],
      ['someone', 'added a note', []],
      ['test', 'started working on it; stopped working on it', ['Working on it: You to Nobody']],
      ['You', 'created it', []],
    ]);
  });
});
