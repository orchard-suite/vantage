/** A dashboard (VAN-5058, VAN-5059 points 5 and 11): its widgets in order, edited in place by its owner, and a shared one a member copies or hides. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { DashboardView } from './dashboard.tsx';
import { WIDGET_KINDS } from '../../../hub/src/widgets/kinds.ts';

withDom();

const SLOTS: WidgetSlot[] = [
  { kind: 'goals', size: 's', data: { year: 2026, daysLeft: 22, rows: [] } },
  { kind: 'item', size: 's', ref: 'SW-4', data: { key: 'SW-4', title: 'Cache the prices', href: '/w/shop/work/SW-4', kindName: 'Shop work', state: 'Building', cls: 'in-progress' } },
  { kind: 'orrery', size: 'l', ref: 'q1', data: { missing: 'this hub reads no Orrery catalog' } },
];

function board(o: Partial<ViewOf<'dashboard'>['board']> = {}): ViewOf<'dashboard'> {
  return { kind: 'dashboard', at: '2026-12-09T17:00:00.000Z', tabs: { own: [{ ref: 'ada/launch', name: 'Launch', href: '/dashboard/ada/launch' }], shared: [{ ref: 'shop/ops', name: 'Ops', href: '/dashboard/shop/ops', space: 'Shop' }], hidden: [], spaces: [{ slug: 'shop', name: 'Shop' }] }, board: { ref: 'ada/launch', workspace: 'ada', slug: 'launch', name: 'Launch', canEdit: true, version: '1', widgets: SLOTS, ...o } };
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

const acts = (): Acts => ({ act: () => undefined, say: () => undefined, refresh: async () => undefined });
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('a dashboard', () => {
  test('is a tab beside Today, its own first, then the shared ones with their space; its widgets sit in order, each as wide as its size spans', () => {
    const { container } = drawIn(<DashboardView view={board()} />);
    expect([...container.querySelectorAll('.vtabs a')].map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Today', null],
      ['Launch', 'page'],
      ['OpsShop', null],
    ]);
    expect([...container.querySelectorAll('.db-cell')].map((c) => c.className)).toEqual(['db-cell s1', 'db-cell s1', 'db-cell s4']);
    expect(container.querySelector('.wg-orrery .wg-miss')!.textContent).toBe('this hub reads no Orrery catalog');
  });

  test('its owner moves, resizes, and removes widgets in place, and each change saves the whole layout from the version read', async () => {
    const { sent } = wire();
    const { container, getByRole, getByLabelText } = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView view={board()} />
      </ActsContext.Provider>,
    );
    fireEvent.click(getByRole('button', { name: 'Customize' }));
    expect(container.querySelectorAll('.wg-mv')).toHaveLength(3);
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

  test('the gallery lists every kind; one that points at one thing asks which, and adds it by pinning', async () => {
    const { sent } = wire();
    const { container, getByRole, getAllByRole } = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView view={board()} />
      </ActsContext.Provider>,
    );
    fireEvent.click(getByRole('button', { name: 'Customize' }));
    fireEvent.click(getAllByRole('button', { name: /Add a widget/ })[0]!);
    expect(container.querySelectorAll('.wgal-card')).toHaveLength(WIDGET_KINDS.length);
    const gallery = within(getByRole('region', { name: 'Add a widget' }));
    expect(gallery.getByRole('button', { name: /^Goals/ }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(gallery.getByRole('button', { name: /^Item/ }));
    fireEvent.change(container.querySelector('.wgal-which input')!, { target: { value: 'SW-12' } });
    fireEvent.submit(container.querySelector('.wgal-which')!);
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/dashboards/ada/launch/pin', method: 'POST', body: { kind: 'item', ref: 'SW-12' } });
  });

  test("a member reads a space's dashboard, copies it to make it their own, or hides it", async () => {
    const { sent } = wire();
    const { queryByRole, getByRole, container } = drawIn(
      <ActsContext.Provider value={acts()}>
        <DashboardView view={board({ ref: 'shop/ops', workspace: 'shop', slug: 'ops', name: 'Ops', space: 'Shop', canEdit: false })} />
      </ActsContext.Provider>,
    );
    expect(queryByRole('button', { name: 'Customize' })).toBeNull();
    expect(container.querySelector('.db-from')!.textContent).toBe('From Shop. Only its owner changes it.');
    fireEvent.click(getByRole('button', { name: 'Copy to mine' }));
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/dashboards/shop/ops/copy', method: 'POST' });
    fireEvent.click(getByRole('button', { name: 'Hide' }));
    await settle();
    expect(sent[1]).toEqual({ url: '/api/v1/me/prefs', method: 'PUT', body: { 'dashboards.hidden': ['shop/ops'] } });
  });
});
