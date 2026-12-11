/** Today's "Your day" (VAN-5052): the hub's own rows first, then the whole day told in chapters, a burst as one count, and a transcript read in place. */
import { withDom } from '../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { foldDay } from '../../../hub/src/day/fold.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { YourDay } from './today-day.tsx';

withDom();

const NOW = Date.now();
const min = (m: number): string => new Date(NOW + m * 60_000).toISOString();
const mail = (i: number, m: number, from: string): Activity => ({ id: `in-${i}`, kind: 'mail-in', at: min(m), title: `Globex order ${4400 + i}`, who: [from] });
const DAY: Activity[] = [
  { id: 'meeting:a', kind: 'meeting', at: min(-300), end: min(-270), title: 'Beacon roadmap walk', who: ['Sam Sample', 'Bob', 'Cy'], people: 3, transcript: 'ready', transcriptRef: 'om-a/t1' },
  { id: 'meeting:b', kind: 'meeting', at: min(-240), end: min(-220), title: 'Comet standup', who: ['Cy', 'Dee'], people: 5, transcript: 'none' },
  { id: 'meeting:c', kind: 'meeting', at: min(-219), end: min(-190), title: 'Globex renewal', who: ['Hal'], people: 2, transcript: 'ready', transcriptRef: 'om-c/t1' },
  ...Array.from({ length: 22 }, (_, i) => mail(i, -150 + i * 2, i % 3 ? 'Fay' : 'Gus')),
  { id: 'meeting:d', kind: 'meeting', at: min(-40), end: min(-15), title: 'Ember launch check-in', who: ['Eve'], people: 4, transcript: 'waiting' },
];
const OWN: Activity[] = [{ id: 'closed:SW-1', kind: 'closed', at: min(-100), title: 'Show the sale price', who: [], key: 'SW-1', href: '/w/shop/work/SW-1' }];

const model = (activity: Activity[], own: boolean, gaps: DayModel['gaps'] = []): DayModel => ({ day: '2026-12-11', label: 'today', today: true, prev: '2026-12-10', zone: 'America/Chicago', at: min(0), own, fold: foldDay(activity, NOW), gaps });

let realFetch: typeof fetch;
let asked: string[];
let whole: (() => void) | undefined;

beforeEach(() => {
  realFetch = globalThis.fetch;
  asked = [];
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/api/v1/day/transcript')) return Promise.resolve(json({ lines: [{ at: '00:00:01', who: 'Sam Sample', text: 'Let us start with Beacon.' }], cut: false }));
    if (url.includes('sources=own')) return Promise.resolve(json(model(OWN, true)));
    // The whole day waits on the person's tools until the test lets it answer.
    return new Promise<Response>((answer) => (whole = () => answer(json(model([...OWN, ...DAY], false)))));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  whole = undefined;
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

function draw() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <YourDay />
    </QueryClientProvider>,
  ).container;
}

describe('Your day', () => {
  test("draws the hub's own rows at once, then the whole day in chapters", async () => {
    const c = draw();
    await settle();
    expect(c.querySelector('.td-p')?.textContent).toContain('closed SW-1');
    expect(c.querySelector('.td-note')?.textContent).toContain('Reading your mail');
    await act(async () => whole?.());
    await settle();
    const labels = [...c.querySelectorAll('.td-when b')].map((b) => b.textContent);
    expect(labels).toEqual(['Meeting', 'Back to back', 'Mail and work', 'Meeting']);
    expect(c.textContent).toContain('Two conversations back to back');
    // Twenty-two mails in under an hour are one count, never twenty-two rows.
    expect(c.textContent).toContain('22 mails came in inside the hour, most from Fay');
    expect([...c.querySelectorAll('.td-tx')].map((t) => t.textContent)).toEqual(['Transcript', 'Not recorded', 'Transcript', 'Transcript not posted yet']);
    expect(c.querySelector('.td-just')?.closest('.td-m')?.textContent).toContain('Ember launch check-in');
    expect(c.querySelector('.td-now')?.textContent).toContain('Now,');
  });

  test('a count opens its rows in place, and a transcript opens in the reader', async () => {
    const c = draw();
    await settle();
    await act(async () => whole?.());
    await settle();
    const count = [...c.querySelectorAll<HTMLElement>('.td-op')].find((o) => o.textContent === '22 mails came in')!;
    expect(count.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(count);
    expect(count.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(count.getAttribute('aria-controls')!)?.classList.contains('open')).toBe(true);
    expect(document.getElementById(count.getAttribute('aria-controls')!)?.querySelectorAll('li')).toHaveLength(22);
    fireEvent.click(c.querySelector('.td-tx.ready')!);
    await settle();
    expect(asked.some((u) => u.includes('/api/v1/day/transcript?ref=om-a%2Ft1'))).toBe(true);
    expect(c.querySelector('.td-lines')?.textContent).toContain('Let us start with Beacon.');
  });
});
