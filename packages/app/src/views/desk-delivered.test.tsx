/** The Desk's Delivered part (VAN-5040): what jobs made, by day, folded, new until opened, each thing one tap away, and Undo that says first what it takes back. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { DeliveryView } from '../../../hub/src/web/desk-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { Delivered } from './desk-delivered.tsx';

withDom();

const NOW = new Date();
// A delivery of this moment: one a minute old is yesterday's in the first minute of a day.
const AT = NOW.toISOString();

const delivery = (o: Partial<DeliveryView> = {}): DeliveryView => ({
  run: 'r1',
  template: 'goals',
  at: AT,
  state: 'done',
  words: '2 notes, a measure',
  things: [
    { kind: 'note', title: 'GOAL-1 (Ship faster)', href: '/w/me/work/GOAL-1' },
    { kind: 'note', title: 'GOAL-2 (Spend less)', href: '/w/me/work/GOAL-2' },
    { kind: 'measure', title: 'GOAL-2 (Spend less)', href: '/w/me/work/GOAL-2' },
  ],
  acts: [],
  fresh: true,
  space: null,
  ...o,
});

function wire(answer: unknown = {}): { readonly sent: { url: string; method: string }[] } {
  const sent: { url: string; method: string }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET' });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('the Delivered part', () => {

  test('Undo the run says first what it will take back, then undoes it; each act keeps its own Undo and Dismiss', async () => {
    const { sent } = wire({ lines: ['would undo 1 change run r1 made: GOAL-2@9 measured 40'], undoable: true });
    const { getByText, getByRole, container } = drawIn(<Delivered list={[delivery({ acts: [{ id: 'x1', title: 'Moved Salary notes into Ada', href: '/w/area/salary-notes', undo: true }] })]} open="r1" />);
    expect([...container.querySelectorAll('.dv-acts button')].map((b) => b.textContent)).toEqual(['Undo', 'Dismiss']);
    fireEvent.click(getByText('Undo what it did'));
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/desk/deliveries/r1/undo', method: 'GET' });
    expect(container.querySelector('.dv-plan')?.textContent).toContain('would undo 1 change');
    fireEvent.click(getByRole('button', { name: 'Undo it' }));
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/desk/deliveries/r1/undo', method: 'POST' });
  });

});
