/** Orrery's self-service actions on a dashboard (VAN-5058 point 8): one pinned action and the list each run in place when the hub draws the form, open in Orrery when it does not, and ask for a check first when the action wants one. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ActionForm, WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { Widget } from './registry.tsx';

withDom();

const AT = new Date(Date.now() - 3_600_000).toISOString();
const RESTART: ActionForm = { id: 'restart', title: 'Restart a workload', description: 'Rolls every pod.', fields: [{ name: 'reason', label: 'Why', type: 'text', required: true }, { name: 'notify', label: 'Tell its owners', type: 'check', required: false, start: true }], targets: [{ id: 'workload:checkout-api', title: 'checkout-api' }], approval: false, confirm: false, href: 'https://orrery.example.com/actions/restart' };

function wire(forms: Record<string, ActionForm>): { readonly sent: { url: string; method: string; body: unknown }[] } {
  const sent: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const id = decodeURIComponent(/orrery\/actions\/([^/]+)/.exec(url)![1]!);
    const answer = url.endsWith('/run') ? { run: 'run-12', state: 'succeeded', message: 'Restarted checkout-api', link: 'https://orrery.example.com/actions/runs/run-12' } : forms[id];
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const refreshed: number[] = [];
const acts = (): Acts => ({ act: () => undefined, say: () => undefined, refresh: async () => void refreshed.push(1) });
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
const drawn = (slot: WidgetSlot) =>
  drawIn(
    <ActsContext.Provider value={acts()}>
      <Widget slot={slot} />
    </ActsContext.Provider>,
  );

describe("Orrery's actions on a dashboard", () => {
  test('one pinned action shows its section, its last run, and Run; the form it draws runs as the reader and says what the run did', async () => {
    const { sent } = wire({ restart: RESTART });
    const slot: WidgetSlot = { kind: 'action', size: 'm', ref: 'restart', data: { id: 'restart', title: 'Restart a workload', description: 'Rolls every pod.', group: 'Platform', last: { state: 'failed', at: AT, href: 'https://orrery.example.com/actions/runs/run-9' }, href: 'https://orrery.example.com/actions/restart' } };
    const { container, getByRole } = drawn(slot);
    expect(container.querySelector('.wg-name')!.textContent).toBe('Platform');
    expect(container.querySelector('.wg-pt')!.textContent).toBe('Restart a workload');
    expect(container.querySelector('.oa-last a')!.textContent).toBe('Failed');
    fireEvent.click(getByRole('button', { name: 'Run Restart a workload' }));
    await settle();
    const dlg = within(container.ownerDocument.querySelector('dialog.oa-dlg') as HTMLElement);
    fireEvent.change(dlg.getByLabelText('Runs on'), { target: { value: 'workload:checkout-api' } });
    fireEvent.change(dlg.getByLabelText(/Why/), { target: { value: 'It hangs' } });
    fireEvent.submit(container.ownerDocument.querySelector('form.oa-form')!);
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/orrery/actions/restart/run', method: 'POST', body: { target: 'workload:checkout-api', inputs: { reason: 'It hangs', notify: true } } });
    expect(dlg.getByRole('status').textContent).toContain('Done. Restarted checkout-api');
    expect(dlg.getByRole('link', { name: /See the run in Orrery/ }).getAttribute('href')).toBe('https://orrery.example.com/actions/runs/run-12');
    expect(refreshed.length).toBeGreaterThan(0);
  });

  test('an action that asks for a check shows what was filled in before it runs; one whose form the hub does not draw opens in Orrery', async () => {
    const rotate: ActionForm = { id: 'rotate', title: 'Rotate a secret', fields: [{ name: 'secret', label: 'Secret', type: 'pick', required: true, values: ['signing-key', 'printer-token'] }], approval: true, confirm: true, href: 'https://orrery.example.com/actions/rotate' };
    const access: ActionForm = { id: 'access', title: 'Ask for repository access', approval: false, confirm: false, href: 'https://orrery.example.com/actions/access' };
    const { sent } = wire({ rotate, access });
    const list: WidgetSlot = { kind: 'actions', size: 'l', data: { actions: [{ id: 'rotate', title: 'Rotate a secret', group: 'Platform' }, { id: 'access', title: 'Ask for repository access', group: 'Access' }], total: 2, href: 'https://orrery.example.com/actions' } };
    const { container, getByRole } = drawn(list);
    expect([...container.querySelectorAll('.oa-sec')].map((s) => s.textContent)).toEqual(['Platform', 'Access']);
    expect([...container.querySelectorAll('.oa-last')].map((s) => s.textContent)).toEqual(['Never run', 'Never run']);
    fireEvent.click(getByRole('button', { name: 'Run Rotate a secret' }));
    await settle();
    const doc = container.ownerDocument;
    expect(doc.querySelector('.oa-note')!.textContent).toBe('It waits for approval before it starts.');
    fireEvent.change(within(doc.querySelector('dialog.oa-dlg') as HTMLElement).getByLabelText(/Secret/), { target: { value: 'printer-token' } });
    fireEvent.submit(doc.querySelector('form.oa-form')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST')).toHaveLength(0);
    expect([...doc.querySelectorAll('.oa-check dd')].map((d) => d.textContent)).toEqual(['printer-token']);
    fireEvent.click(within(doc.querySelector('.oa-check') as HTMLElement).getByRole('button', { name: 'Run it' }));
    await settle();
    expect(sent.at(-1)).toMatchObject({ url: '/api/v1/orrery/actions/rotate/run', body: { inputs: { secret: 'printer-token' } } });
    fireEvent.click(within(doc.querySelector('dialog.oa-dlg') as HTMLElement).getByRole('button', { name: 'Close' }));
    await settle();
    fireEvent.click(getByRole('button', { name: 'Run Ask for repository access' }));
    await settle();
    expect(doc.querySelector('form.oa-form')).toBeNull();
    expect(within(doc.querySelector('dialog.oa-dlg') as HTMLElement).getByRole('link', { name: /Open its form in Orrery/ }).getAttribute('href')).toBe('https://orrery.example.com/actions/access');
  });
});
