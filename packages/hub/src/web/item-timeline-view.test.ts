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
});
