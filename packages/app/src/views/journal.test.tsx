import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import { defaultPrefs } from '../../../hub/src/prefs/model.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { JournalView } from './journal.tsx';

withDom();

const head: SpaceHead = { slug: 'me', name: 'Your space', kind: 'personal', author: true, visiting: false, pills: [], copies: [], scopes: [] };
const one = { id: 'v1', when: '2026-11-30 09:00 UTC', who: 'A User by hand', rollback: false };
const two = { id: 'v2', when: '2026-11-30 10:00 UTC', who: 'A User via vantage', rollback: false };

function journal(o: Partial<ViewOf<'journal'>> = {}): ViewOf<'journal'> {
  return { kind: 'journal', head, slug: 'me', writable: true, day: '2026-11-30', today: '2026-12-02', month: '2026-11', written: ['2026-11-30'], text: '# Monday\n', revision: 'r2', last: two, versions: [two, one], body: { kind: 'day', parts: [{ restricted: false, html: '<p>Second.</p>' }] }, ...o };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

function wire(status: number, body: unknown): { url: string; method: string; body: unknown }[] {
  const sent: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

describe('the Journal', () => {
  test('reads one day, moves by day, and marks the days written on the month', () => {
    const { container } = drawIn(<JournalView view={journal()} />);
    expect(container.querySelector('#t-head')?.textContent).toBe('Monday, November 30, 2026');
    expect(container.querySelector('a[aria-label="The day before"]')?.getAttribute('href')).toBe('/w/me?tab=journal&day=2026-11-29');
    expect(container.querySelector('a[aria-label="The day after"]')?.getAttribute('href')).toBe('/w/me?tab=journal&day=2026-12-01');
    expect(container.querySelector('.jr-nav a.btn.sm:not(.icon)')?.textContent).toBe('Today');
    const on = container.querySelector('a[aria-current="date"]')!;
    expect(on.className).toBe('on');
    expect(on.getAttribute('aria-label')).toBe('Monday, November 30, 2026, written');
    expect(container.querySelector('.jr-cal-key')?.textContent).toBe('1 day written this month');
    expect(container.querySelector('.jr-text')?.innerHTML).toBe('<p>Second.</p>');
    expect(container.querySelector('.jr-meta')?.textContent).toBe('Last written 2026-11-30 10:00 UTC, A User via vantage. Revision r2.');
  });

  test("the month's weeks start on the reader's first day", () => {
    const heads = (start: 'monday' | 'sunday') => {
      const { container, unmount } = drawIn(<JournalView view={journal()} />, testFrame({ shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), 'week.start': start } } }));
      const out = [...container.querySelectorAll('.jr-cal-grid > span[aria-hidden]')].slice(0, 2).map((s) => s.textContent);
      unmount();
      return out;
    };
    expect(heads('sunday')).toEqual(['Su', 'Mo']);
    expect(heads('monday')).toEqual(['Mo', 'Tu']);
  });

  test('lists versions, the newest current, each older one to read, compare, and roll back', () => {
    const { container } = drawIn(<JournalView view={journal()} />);
    const rows = [...container.querySelectorAll('.jr-versions li')];
    expect(rows[0]!.querySelector('.pill')?.textContent).toBe('Current');
    expect([...rows[1]!.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/w/me?tab=journal&day=2026-11-30&v=v1', '/w/me?tab=journal&day=2026-11-30&cmp=v1']);
    expect(rows[1]!.querySelector('button')?.textContent).toBe('Roll back');
  });

  test('saves a hand edit against the revision read, and a day that moved since says so', async () => {
    let refreshed = 0;
    const said: string[] = [];
    const acts: Acts = { act: () => undefined, say: (s) => void said.push(s), refresh: async () => void refreshed++ };
    const draw = () => drawIn(<ActsContext.Provider value={acts}><JournalView view={journal()} /></ActsContext.Provider>);
    const sent = wire(200, { revision: 'r3' });
    const { container, unmount } = draw();
    (container.querySelector('#jr-text') as HTMLTextAreaElement).value = '# Monday\n\nThird.\n';
    fireEvent.submit(container.querySelector('.jr-edit form')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/workspaces/me/journal/2026-11-30', method: 'PUT', body: { text: '# Monday\n\nThird.\n', revision: 'r2' } }]);
    expect(refreshed).toBe(1);
    unmount();
    wire(409, { error: 'moved' });
    const again = draw();
    fireEvent.submit(again.container.querySelector('.jr-edit form')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(said[0]).toContain('This day changed since you opened it');
    expect(refreshed).toBe(1);
  });

  test('rolls back to a version, and opens the day it wrote', async () => {
    const sent = wire(200, { day: '2026-11-30' });
    const { container } = drawIn(<JournalView view={journal()} />);
    fireEvent.click(container.querySelector('.jr-versions li:nth-child(2) button')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/workspaces/me/journal/2026-11-30/rollback', method: 'POST', body: { version: 'v1', revision: 'r2' } }]);
    expect(`${location.pathname}${location.search}`).toBe('/w/me?tab=journal&day=2026-11-30');
  });

  test('shows a compare as a diff, and an old version with its own roll back', () => {
    const cmp = drawIn(<JournalView view={journal({ body: { kind: 'compare', at: one, diff: '-First.\n+Second.' } })} />).container;
    expect(cmp.querySelector('.jr-note')?.textContent).toContain('Comparing the version of 2026-11-30 09:00 UTC, A User by hand');
    expect(cmp.querySelector('.jr-diff')?.textContent).toBe('-First.\n+Second.');
    const read = drawIn(<JournalView view={journal({ body: { kind: 'read', at: one, html: '<p>First.</p>' } })} />).container;
    expect(read.querySelector('.jr-note button')?.textContent).toBe('Roll back to this');
  });

  test("its person's restricted passages sit where they were written, marked, and a reader who may not write gets no editor", () => {
    const body = { kind: 'day' as const, parts: [{ restricted: false, html: '<p>Morning.</p>' }, { restricted: true, html: '<p>Pay.</p>' }, { restricted: false, html: '<p>Evening.</p>' }], area: 'me-restricted' };
    const { container } = drawIn(<JournalView view={journal({ body })} />);
    expect([...container.querySelectorAll('.jr-day > .jr-text, .jr-day > .jr-area')].map((x) => x.className)).toEqual(['rec-body jr-text', 'jr-area', 'rec-body jr-text']);
    expect(container.querySelector('.jr-area a')?.getAttribute('href')).toBe('/w/me-restricted?tab=journal&day=2026-11-30');
    const team = drawIn(<JournalView view={journal({ writable: false, body: { kind: 'day', parts: [] } })} />).container;
    expect(team.querySelector('.none-here')?.textContent).toBe('Nothing written on this day.');
    expect(team.querySelector('#jr-text')).toBeNull();
    expect(team.querySelector('.jr-versions button')).toBeNull();
  });
});
