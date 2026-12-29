/**
 * Today's Agents lane grows as the agents work (VANW-1378): a `pulse` on
 * the reader's own stream adds its minute's bar at once, with no read of
 * the day again, and the page holds one stream however many parts listen.
 */
import { withDom } from '../testing/dom.ts';
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DayModel } from '../../../hub/src/day/model.ts';
import { DAY_LANES } from '../../../hub/src/day/lanes.ts';
import { minuteOf } from '../../../hub/src/day/pulse-model.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { hearPerson } from '../lib/person-stream.ts';
import { PERSON_EVENTS_PATH } from '../../../hub/src/web/app-paths.ts';
import { DayWidget } from './day.tsx';

withDom();

const opened: FakeSource[] = [];
class FakeSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly readyState = 1;
  closed = false;
  readonly heard = new Map<string, ((e: { readonly data: string }) => void)[]>();
  constructor(readonly url: string) {
    opened.push(this);
  }
  addEventListener(type: string, f: (e: { readonly data: string }) => void): void {
    this.heard.set(type, [...(this.heard.get(type) ?? []), f]);
  }
  say(type: string, data: unknown): void {
    for (const f of this.heard.get(type) ?? []) f({ data: JSON.stringify(data) });
  }
  close(): void {
    this.closed = true;
  }
}

// Half past an hour: twenty minutes ago and this one sit in the hour that holds now, far enough apart for a bar each however narrow the hour is drawn.
const now = Date.parse('2026-03-04T10:30:20Z');
const NOW = minuteOf(now);
const SOURCE = { id: 'run:a', title: 'Cache the prices', href: '/runs/a' };
const model: DayModel = {
  day: dayOf(now),
  label: 'today',
  today: true,
  prev: '2026-01-01',
  zone: 'UTC',
  at: new Date(now).toISOString(),
  own: false,
  fold: { chapters: [], beside: [], counts: { in: 0, out: 0, saidIn: 0, saidOut: 0, talks: 0, talkMinutes: 0, closed: 0, asked: 0, settled: 0, runs: 0, made: 0 } },
  gaps: [],
  sees: ['run'],
  lanes: DAY_LANES,
  hidden: { bots: [], alerts: 0 },
  pulse: { bins: [[NOW - 20, 3, [0]]], sources: [SOURCE] },
};

let reads = 0;
beforeAll(() => {
  setSystemTime(new Date(now));
  (globalThis as { EventSource?: unknown }).EventSource = FakeSource;
  const answer = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = (async (url: string) => {
    if (url.includes('/api/v1/day/look')) return answer({ since: null });
    if (url.includes('/api/v1/day')) {
      reads++;
      return answer(model);
    }
    return answer({});
  }) as typeof fetch;
});
afterAll(() => {
  // The window's own teardown puts the real fetch back; a copy kept from this file's load is that window's, closed by now.
  setSystemTime();
});

describe("today's agents lane", () => {
  test('a pulse on the stream adds its bar now, with no read of the day again', async () => {
    const v = render(
      <QueryClientProvider client={new QueryClient()}>
        <DayWidget size="l" />
      </QueryClientProvider>,
    );
    const bars = () => [...v.container.querySelectorAll('.rb-pulse rect')].map((r) => r.getAttribute('aria-label'));
    // The day's reads answer at once here; the page draws once they are in.
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 100));
      });
    await settle();
    expect(bars()).toHaveLength(1);
    const read = reads;
    // Another part of the page listens too: still one stream.
    const stop = hearPerson('items', () => undefined);
    expect(opened.filter((s) => !s.closed)).toHaveLength(1);
    const stream = opened.find((s) => !s.closed)!;
    expect(stream.url).toBe(PERSON_EVENTS_PATH);
    act(() => stream.say('pulse', { bins: [[NOW, 5, [0]]], sources: [SOURCE] }));
    expect(bars()).toHaveLength(2);
    expect(bars()[1]).toContain('5 agent events');
    await settle();
    expect(reads).toBe(read);
    stop();
    v.unmount();
    expect(stream.closed).toBe(true);
  });
});
