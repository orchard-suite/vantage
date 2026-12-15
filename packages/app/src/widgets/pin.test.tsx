/** Pin to dashboard (VAN-5058): the dashboards a person changes, the ones that already show it marked, and a new one. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { PinMenu } from './pin.tsx';

withDom();

const DASHBOARDS = [
  { ref: 'ada/launch', workspace: 'ada', space: 'Ada', slug: 'launch', name: 'Launch', href: '/dashboard/ada/launch', own: true, pins: ['item:SW-4', 'orrery:q1'] },
  { ref: 'shop/ops', workspace: 'shop', space: 'Shop', slug: 'ops', name: 'Ops', href: '/dashboard/shop/ops', own: false, pins: [] },
];

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('pin to dashboard', () => {
  test('marks a dashboard that already shows it, and pins to another', async () => {
    const sent: { url: string; method: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
      const body = url === '/api/v1/dashboards' ? { dashboards: DASHBOARDS } : { status: 'saved' };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const said: string[] = [];
    const acts: Acts = { act: () => undefined, say: (t: string) => void said.push(t), refresh: async () => undefined };
    const { container, getByRole } = drawIn(
      <ActsContext.Provider value={acts}>
        <PinMenu what={{ kind: 'item', ref: 'SW-4' }} />
      </ActsContext.Provider>,
    );
    const menu = container.querySelector('details')!;
    menu.open = true;
    fireEvent(menu, new Event('toggle'));
    await settle();
    const launch = getByRole('menuitem', { name: /^Launch/ });
    expect([launch.hasAttribute('disabled'), launch.textContent]).toEqual([true, 'LaunchPinned']);
    const ops = getByRole('menuitem', { name: /^Ops/ });
    expect([ops.hasAttribute('disabled'), ops.textContent]).toEqual([false, 'Ops, shared in Shop']);
    fireEvent.click(ops);
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/dashboards/shop/ops/pin', method: 'POST', body: { kind: 'item', ref: 'SW-4' } });
    expect(said).toEqual(['Pinned to Ops.']);
  });
});
