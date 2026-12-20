/** Today's asks: the ask that takes the lead after a press is pressed in place, never left with the last one's busy buttons. */
import { withDom } from '../testing/dom.ts';
import { expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { AsksWidget } from './asks.tsx';

withDom();
const AT = new Date(Date.now() - 3_600_000).toISOString();
const ask = (id: string) => ({
  row: { id, key: 'orrery', title: `Apply infrastructure on ${id}`, lane: 'approve', form: 'approval', at: AT, weight: 0 },
  stage: { acts: [{ label: 'Approve', primary: true, api: `/api/x/${id}`, body: {} }] },
});
const data = (ids: string[]) => ({ rows: ids.map(ask), shown: 5, total: ids.length, lanes: { approve: ids.length, answer: 0, decide: 0, do: 0 } }) as never;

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
  await act(() => new Promise((r) => setTimeout(r, 10)));
  expect(container.querySelector('.ak-next h3')!.textContent).toContain('on b');
  expect(lead().disabled).toBe(false);
});
