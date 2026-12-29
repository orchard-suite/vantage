import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { JournalView } from './journal.tsx';
import { Reply, wire as wired, withWire } from '../testing/wire.ts';

withDom();
withWire();

const wire = (status: number, body: unknown) => wired(() => new Reply(status, body));

const head: SpaceHead = { slug: 'me', name: 'Your space', kind: 'personal', author: true, visiting: false, pills: [], copies: [], scopes: [] };
const one = { id: 'v1', when: '2026-11-30 09:00 UTC', who: 'A User by hand', writer: 'by hand', on: '2026-11-30', minute: 540, size: 12, rollback: false };
const two = { id: 'v2', when: '2026-11-30 10:00 UTC', who: 'A User via vantage', writer: 'vantage', on: '2026-11-30', minute: 600, size: 20, rollback: false };

function journal(o: Partial<ViewOf<'journal'>> = {}): ViewOf<'journal'> {
  return { kind: 'journal', head, slug: 'me', writable: true, asks: false, day: '2026-11-30', today: '2026-12-02', month: '2026-11', days: [{ day: '2026-11-30', size: 20 }], subjects: [], words: 2, text: '# Monday\n', revision: 'r2', last: two, versions: [two, one], delivered: [], notes: { count: 0, shown: [] }, body: { kind: 'day', parts: [{ restricted: false, html: '<p>Second.</p>' }] }, ...o };
}

describe('the Journal', () => {

  test('saves a hand edit against the revision read, and a day that moved since says so', async () => {
    let refreshed = 0;
    const said: string[] = [];
    const acts: Acts = { act: () => undefined, create: () => undefined, say: (s) => void said.push(s), refresh: async () => void refreshed++ };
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
    fireEvent.click([...container.querySelectorAll('.jr-tabs button')].find((b) => b.textContent?.startsWith('History'))!);
    fireEvent.click(container.querySelector('.jr-sit:not(.cur) .jr-link')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/workspaces/me/journal/2026-11-30/rollback', method: 'POST', body: { version: 'v1', revision: 'r2' } }]);
    expect(`${location.pathname}${location.search}`).toBe('/w/me?tab=journal&day=2026-11-30');
  });

  test('a delivery sits folded before the subject written after it arrived, and one after every subject closes the day', () => {
    const brief = { run: 'r1', title: 'Morning brief', job: 'day-brief', on: '2026-11-30', minute: 420, words: 'a page', review: 0, restricted: false, kept: false, href: '/w/me/briefing', html: '<p>The till is short.</p>', things: [] };
    const html = '<h2 data-anchor="alpha">Alpha</h2><p>A.</p><h2 data-anchor="beta">Beta</h2><p>B.</p>';
    const { container } = drawIn(<JournalView view={journal({ subjects: [{ id: 'alpha', text: 'Alpha' }, { id: 'beta', text: 'Beta' }], delivered: [{ ...brief, before: 'beta' }, { ...brief, run: 'r2', title: 'Evening brief' }], body: { kind: 'day', parts: [{ restricted: false, html }] } })} />);
    const order = [...container.querySelectorAll('.jr-day h2, .jr-day .jr-dl')].map((x) => (x.classList.contains('jr-dl') ? x.querySelector('b')!.textContent : x.textContent));
    expect(order).toEqual(['Alpha', 'Morning brief', 'Beta', 'Evening brief']);
    expect(container.querySelector('.jr-dl-text')).toBeNull();
    fireEvent.click(container.querySelector('.jr-dl-head')!);
    expect(container.querySelector('.jr-dl-text')!.textContent).toBe('The till is short.');
  });
});

