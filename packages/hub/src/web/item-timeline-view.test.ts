import { describe, expect, test } from 'bun:test';
import { timelineHtml } from './item-timeline-view.ts';
import type { TimelineEntry } from './item-timeline.ts';

const keys = { get: () => undefined };
const entry = (changes: TimelineEntry['changes']): TimelineEntry => ({ at: '2026-11-25T14:57:00Z', by: 'person', who: 'Avery Example', what: 'changed it in Jira', changes });

describe('the timeline on an item page', () => {
  test("a change too long to keep says it changed, and a tracker's date reads as the day", () => {
    const html = timelineHtml([entry([{ field: 'Description' }, { field: 'Due date', from: '2026-12-02 00:00:00.0', to: '2026-12-03 00:00:00.0' }])], 0, keys, '', '/api/v1/items/SW-1');
    expect(html).toContain('<dt>Description</dt><dd><span>changed</span></dd>');
    expect(html).not.toContain('00:00:00');
    expect(html).toContain('2026-12-03');
  });

  test('says how many of the oldest events it leaves out, and nothing when it shows them all', () => {
    expect(timelineHtml([entry([])], 12, keys, '', '/api/v1/items/SW-1')).toContain('12 older events are hidden.');
    expect(timelineHtml([entry([])], 0, keys, '', '/api/v1/items/SW-1')).not.toContain('tl-older');
  });

  test("reads newest first under the note box, folds an agent's wordless lines, and names the reader as you", () => {
    const me = 'owner@example.com';
    const at = (m: number): string => `2026-12-03T14:${String(m).padStart(2, '0')}:00Z`;
    const entries: TimelineEntry[] = [
      { at: at(34), by: 'person', who: me, what: 'created it', changes: [] },
      { at: at(35), by: 'agent', who: 'test', for: me, what: 'started working on it', changes: [] },
      { at: at(36), by: 'agent', who: 'test', for: me, what: 'started try 1', changes: [] },
      { at: at(50), by: 'agent', who: 'test', for: me, what: 'stopped working on it', changes: [] },
      { at: at(57), by: 'agent', who: 'helper', for: 'someone@example.com', what: 'added a note', changes: [], text: 'The run proved the new fields.' },
    ];
    const html = timelineHtml(entries, 0, keys, '<form class="item-say"></form>', '/api/v1/items/SW-1', me);
    expect(html.indexOf('item-say')).toBeLessThan(html.indexOf('tl-list'));
    expect(html.indexOf('The run proved')).toBeLessThan(html.indexOf('3 steps'));
    expect(html.indexOf('3 steps')).toBeLessThan(html.indexOf('created it'));
    expect(html.match(/class="tl-fold"/g)?.length).toBe(1);
    expect(html).toContain('<b>You</b>');
    expect(html).not.toContain(`for ${me}`);
    expect(html).toContain('<span class="tl-for">for someone</span>');
  });
});
