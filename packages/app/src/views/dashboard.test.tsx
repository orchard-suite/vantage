/** A dashboard (VAN-5058, VAN-5059 points 5 and 11): its widgets in order, edited in place by its owner, and a shared one a member copies or hides. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { DashboardView } from './dashboard.tsx';

withDom();

const SLOTS: WidgetSlot[] = [
  { kind: 'goals', size: 's', data: { year: 2026, daysLeft: 22, rows: [] } },
  { kind: 'item', size: 's', ref: 'SW-4', data: { key: 'SW-4', title: 'Cache the prices', href: '/w/shop/work/SW-4', kindName: 'Shop work', state: 'Building', cls: 'in-progress' } },
  { kind: 'orrery', size: 'l', ref: 'q1', data: { missing: 'this hub reads no Orrery catalog' } },
];

function board(o: Partial<ViewOf<'dashboard'>['board']> = {}): ViewOf<'dashboard'> {
  return { kind: 'dashboard', at: '2026-12-09T17:00:00.000Z', tabs: { own: [{ ref: 'ada/launch', name: 'Launch', href: '/dashboard/ada/launch' }], shared: [{ ref: 'shop/ops', name: 'Ops', href: '/dashboard/shop/ops', space: 'Shop' }], hidden: [] }, board: { ref: 'ada/launch', workspace: 'ada', slug: 'launch', name: 'Launch', canEdit: true, version: '1', widgets: SLOTS, ...o } };
}

function wire(): { readonly sent: { url: string; method: string; body: unknown }[] } {
  const sent: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify({ status: 'saved', version: '2', href: '/dashboard/ada/ops' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const acts = (): Acts => ({ act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => undefined });
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('a dashboard', () => {
  test('moving, removing, or resizing one widget never changes another: each change saves the whole layout from the version read', async () => {
    const { sent } = wire();
    const { container, getByRole, getByLabelText } = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView board={board().board} bar={null} gone="/" hidden={[]} />
      </ActsContext.Provider>,
    );
    fireEvent.click(getByRole('button', { name: 'Customize' }));
    fireEvent.click(getByLabelText('Move Item SW-4 earlier'));
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/dashboards/ada/launch', method: 'PUT', body: { name: 'Launch', version: '1', widgets: [{ kind: 'item', size: 's', ref: 'SW-4' }, { kind: 'goals', size: 's' }, { kind: 'orrery', size: 'l', ref: 'q1' }] } });
    fireEvent.click(getByLabelText('Remove Orrery query q1'));
    await settle();
    expect(sent[1]!.body).toEqual({ name: 'Launch', version: '2', widgets: [{ kind: 'item', size: 's', ref: 'SW-4' }, { kind: 'goals', size: 's' }] });
    fireEvent.click(container.querySelectorAll('.db-cell')[1]!.querySelector('[role=radio][aria-checked=false]')!);
    await settle();
    expect((sent[2]!.body as { widgets: unknown[] }).widgets[1]).toEqual({ kind: 'goals', size: 'm' });
  });
});
