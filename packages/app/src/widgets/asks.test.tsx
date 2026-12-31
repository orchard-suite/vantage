/** Today's asks: the ask that takes the lead after a press is pressed in place, never left with the last one's busy buttons. */
import { withDom } from '../testing/dom.ts';
import { expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { setTimeZone } from '../../../hub/src/day.ts';
import { AsksWidget } from './asks.tsx';

withDom();
const AT = new Date(Date.now() - 3_600_000).toISOString();
const ask = (id: string) => ({
  row: { id, key: 'orrery', title: `Apply infrastructure on ${id}`, lane: 'approve', form: 'approval', at: AT, weight: 0 },
  stage: { acts: [{ label: 'Approve', primary: true, method: 'PUT', api: `/api/x/${id}`, body: {} }] },
});
const data = (ids: string[]) => ({ rows: ids.map(ask), shown: 5, total: ids.length, lanes: { approve: ids.length, answer: 0, decide: 0, do: 0 } }) as never;

/** Lets the page work until a thing is so: an answer comes when it comes, never within a number of milliseconds. */
async function until(so: () => boolean): Promise<void> {
  for (let turns = 0; turns < 500 && !so(); turns++) await act(() => new Promise((r) => setTimeout(r, 0)));
}

test('after an approve, the next ask in the lead keeps its Approve enabled', async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ state: 'done' }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
  let set: (d: never) => void = () => undefined;
  const { useState } = await import('react');
  function Host() {
    const [d, setD] = useState(data(['a', 'b', 'c']));
    set = setD;
    return <AsksWidget data={d} size="l" />;
  }
  const acts: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => { set(data(['b', 'c'])); } };
  const { container } = drawIn(<ActsContext.Provider value={acts}><Host /></ActsContext.Provider>);
  const lead = () => container.querySelector('.ak-next button') as HTMLButtonElement;
  expect(lead().disabled).toBe(false);
  fireEvent.click(lead());
  await until(() => container.querySelector('.ak-next h3')!.textContent!.includes('on b'));
  expect(container.querySelector('.ak-next h3')!.textContent).toContain('on b');
  expect(lead().disabled).toBe(false);
});

test('a press goes out by its act\'s own method, leaves before the hub answers, stays gone while a read still lists it, and comes back when the act fails', async () => {
  let answer: (r: Response) => void = () => undefined;
  const sent: string[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    return new Promise<Response>((r) => (answer = r));
  }) as unknown as typeof fetch;
  let refreshed = 0;
  const acts: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const { container } = drawIn(<ActsContext.Provider value={acts}><AsksWidget data={data(['a', 'b', 'c'])} size="l" /></ActsContext.Provider>);
  const title = () => container.querySelector('.ak-next h3')!.textContent;
  fireEvent.click(container.querySelector('.ak-next button')!);
  await act(() => new Promise((r) => setTimeout(r, 0)));
  expect(title()).toContain('on b');
  expect(sent).toEqual(['PUT /api/x/a']);
  answer(new Response(JSON.stringify({ state: 'succeeded' }), { status: 200, headers: { 'content-type': 'application/json' } }));
  await until(() => refreshed === 1);
  expect(refreshed).toBe(1);
  expect(title()).toContain('on b');
  fireEvent.click(container.querySelector('.ak-next button')!);
  await until(() => title()!.includes('on c'));
  expect(title()).toContain('on c');
  answer(new Response(JSON.stringify({ state: 'failed', message: 'Not yours to approve' }), { status: 200, headers: { 'content-type': 'application/json' } }));
  await until(() => title()!.includes('on b'));
  expect(title()).toContain('on b');
});

test("the lead ask snoozes until a day and time on the reader's own clock, and says when it comes back", async () => {
  const sent: { readonly url: string; readonly body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ status: 'done' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  const said: string[] = [];
  const acts: Acts = { act: () => undefined, create: () => undefined, say: (t) => void said.push(t), refresh: async () => undefined };
  const d = data(['a']) as unknown as { rows: Record<string, unknown>[] };
  d.rows[0]!['snooze'] = ['Tomorrow'];
  const { container } = drawIn(<ActsContext.Provider value={acts}><AsksWidget data={d as never} size="l" /></ActsContext.Provider>);
  setTimeZone('America/Chicago');
  try {
    fireEvent.change(container.querySelector('input[name=day]')!, { target: { value: '2999-01-04' } });
    fireEvent.change(container.querySelector('input[name=time]')!, { target: { value: '09:00' } });
    fireEvent.submit(container.querySelector('.snooze-day')!);
    await until(() => said.length > 0);
    expect(sent).toEqual([{ url: '/api/v1/items/orrery/hold', body: { snooze: '2999-01-04T15:00:00.000Z' } }]);
    expect(said[0]).toContain('Jan 4, 2999, 9:00 AM CST');
  } finally {
    setTimeZone('UTC');
  }
});
