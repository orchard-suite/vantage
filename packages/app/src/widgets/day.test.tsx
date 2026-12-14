/** The day widget (VAN-5056, VAN-5057): the hub's own rows first, then the whole day on the ribbon, the meeting just ended with its transcript, a mark's card, and the full day. */
import { withDom } from '../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { foldDay } from '../../../hub/src/day/fold.ts';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { DayWidget } from './day.tsx';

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

const ALL: DayModel['sees'] = ['closed', 'mail-in', 'mail-out', 'meeting', 'call'];
const model = (activity: Activity[], own: boolean, gaps: DayModel['gaps'] = [], sees: DayModel['sees'] = ALL): DayModel => ({ day: '2026-12-11', label: 'today', today: true, prev: '2026-12-10', zone: 'America/Chicago', at: min(0), own, fold: foldDay(activity, NOW), gaps, sees });

let realFetch: typeof fetch;
let asked: string[];
let whole: (() => void) | undefined;
/** The whole day as a hub with no Microsoft 365 tools answers it. */
let unhooked = false;

beforeEach(() => {
  realFetch = globalThis.fetch;
  asked = [];
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/api/v1/day/transcript/download')) return Promise.resolve(new Response('Beacon roadmap walk\n', { status: 200, headers: { 'content-type': 'text/plain', 'content-disposition': `attachment; filename="Beacon roadmap walk transcript.txt"; filename*=UTF-8''Beacon%20roadmap%20walk%20transcript.txt` } }));
    if (url.includes('/api/v1/day/transcript')) return Promise.resolve(json({ lines: [{ at: '00:00:01', who: 'Sam Sample', text: 'Let us start with Beacon.' }], cut: false }));
    if (url.includes('sources=own')) return Promise.resolve(json(model(OWN, true, [], unhooked ? ['closed'] : ALL)));
    // The whole day waits on the person's tools until the test lets it answer.
    return new Promise<Response>((answer) => (whole = () => answer(json(unhooked ? model(OWN, false, [{ source: 'microsoft', gap: 'off' }], ['closed']) : model([...OWN, ...DAY], false)))));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  whole = undefined;
  unhooked = false;
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

function draw(size: 's' | 'l' = 'l') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DayWidget size={size} />
    </QueryClientProvider>,
  ).container;
}

const bars = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('.dd-bar')].map((b) => b.getAttribute('aria-label'));

describe('Your day', () => {
  test("draws the hub's own rows at once, then the whole day on the ribbon with the meeting just ended above it", async () => {
    const c = draw();
    await settle();
    expect(c.querySelector('.dd-pill')?.getAttribute('aria-label')).toBe('SW-1 Show the sale price');
    expect(c.querySelector('.td-note')?.textContent).toContain('Reading your mail');
    await act(async () => whole?.());
    await settle();
    expect(bars(c)).toHaveLength(4);
    // Each meeting is one block with its title in it, however short, and a bar at its true length.
    expect([...c.querySelectorAll('.dd-bar')].map((b) => [b.querySelector('.dd-bt')?.textContent, b.querySelector('.dd-len') !== null])).toEqual([
      ['Beacon roadmap walk', true],
      ['Comet standup', true],
      ['Globex renewal', true],
      ['Ember launch check-in', true],
    ]);
    expect(bars(c)[0]).toContain('Beacon roadmap walk');
    expect(bars(c)[0]).toContain('transcript ready');
    // Twenty-two mails in under an hour sit in a few bins on the mail lane, never twenty-two marks.
    const bins = [...c.querySelectorAll('.dd-bin.up')];
    expect(bins.length).toBeLessThan(5);
    expect(bins.reduce((n, b) => n + Number(b.querySelector('em')?.textContent ?? 1), 0)).toBe(22);
    const just = c.querySelector('.dd-just')!;
    expect(just.textContent).toContain('Ember launch check-in');
    expect(just.textContent).toContain('Transcript not posted yet');
    expect(c.querySelector('.dd-now')).not.toBeNull();
    expect(c.querySelector('.wg-hint')?.textContent).toContain('4 conversations, 22\u00a0in, 1\u00a0closed');
  });

  test('at its small size, the day is an instrument: its count, the working hours as one strip, and no ribbon', async () => {
    const c = draw('s');
    await act(async () => whole?.());
    await settle();
    expect(c.querySelector('.wg-day.wg-s .dw-small .wg-n')?.textContent).toBe('4');
    expect(c.querySelector('.dw-strip')).not.toBeNull();
    expect(c.querySelector('.dw-wide')).toBeNull();
    expect(bars(c)).toHaveLength(0);
  });

  test('a day with no mail or meetings connected draws only the Work lane', async () => {
    unhooked = true;
    const c = draw();
    await settle();
    // A source the hub has never seen reach the person draws no lane and no note while the tools are read, so nothing shows and then goes.
    expect([...c.querySelectorAll('.dd-name b')].map((b) => b.textContent)).toEqual(['Work']);
    expect(c.querySelector('.td-note')).toBeNull();
    await act(async () => whole?.());
    await settle();
    expect([...c.querySelectorAll('.dd-name b')].map((b) => b.textContent)).toEqual(['Work']);
    expect(c.querySelector('.dd-pill')?.getAttribute('aria-label')).toBe('SW-1 Show the sale price');
    expect(c.querySelector('.td-note')?.textContent).toContain('an admin switches on');
  });

  test('a meeting opens its card with who was there and its transcript to read or download', async () => {
    const realUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = () => 'blob:transcript';
    URL.revokeObjectURL = () => undefined;
    const c = draw();
    await settle();
    await act(async () => whole?.());
    await settle();
    const beacon = [...c.querySelectorAll<HTMLElement>('.dd-bar')].find((b) => b.getAttribute('aria-label')?.startsWith('Beacon'))!;
    fireEvent.click(beacon);
    expect(beacon.getAttribute('aria-expanded')).toBe('true');
    const card = c.querySelector('.dd-card')!;
    expect(card.querySelector('.dd-ct')?.textContent).toBe('Beacon roadmap walk');
    expect(card.querySelector('.dd-ppl')?.textContent).toContain('Sam Sample, Bob, Cy');
    fireEvent.click([...card.querySelectorAll('button')].find((b) => b.textContent === 'Download')!);
    await settle();
    expect(asked.some((u) => u.includes('/api/v1/day/transcript/download?ref=om-a%2Ft1&name=Beacon+roadmap+walk'))).toBe(true);
    fireEvent.click([...card.querySelectorAll('button')].find((b) => b.textContent === 'Read transcript')!);
    await settle();
    expect(c.querySelector('.td-lines')?.textContent).toContain('Let us start with Beacon.');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(c.querySelector('.dd-card')).toBeNull();
    URL.createObjectURL = realUrl.create;
    URL.revokeObjectURL = realUrl.revoke;
  });

  test('the full day tells the chapters, and a row says who, and opens its items in place', async () => {
    const c = draw();
    await settle();
    await act(async () => whole?.());
    await settle();
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Full day')!);
    await settle();
    const full = c.querySelector('.dd-full')!;
    expect([...full.querySelectorAll('.dd-chap .dd-ct')].map((t) => t.textContent)).toEqual(['Beacon roadmap walk', 'Two back to back, 50 min', '22 came in and one closed', 'Ember launch check-in', 'Between things']);
    expect(full.querySelectorAll('.dd-node.talk')).toHaveLength(4);
    const count = [...full.querySelectorAll<HTMLElement>('.dd-op')].find((o) => o.textContent === 'From Fay and Gus')!;
    expect(count.nextElementSibling?.classList.contains('dd-fm')).toBe(false);
    fireEvent.click(count);
    expect(count.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(count.getAttribute('aria-controls')!)?.querySelectorAll('li')).toHaveLength(22);
    fireEvent.click(full.querySelector('[aria-label="Close the full day"]')!);
    expect(c.querySelector('.dd-fd')).toBeNull();
  });
});
