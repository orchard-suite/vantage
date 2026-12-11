import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { NO_WEIGHT } from '../../../hub/src/desk/weight.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { TodayView } from './today.tsx';

withDom();

const AT = new Date(Date.now() - 3_600_000).toISOString();

const row = (id: string, o: Partial<DeskRow> = {}): DeskRow => ({ id, lane: 'decide', form: 'record', key: id.split(':')[1]!, keyHref: '/', title: `Title of ${id}`, what: 'record', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', at: AT, href: '/', weight: NO_WEIGHT, ...o });

const accept: StageView = { form: 'record', row: row('record:SHOP-3001'), ask: 'Accept this record?', lead: 'Prices are cached', rest: null, position: null, changes: [], acts: [{ label: 'Accept', icon: 'check', method: 'POST', api: '/api/v1/decisions/SHOP-3001/accept', body: {}, primary: true }, { label: 'Decline', icon: 'close', method: 'POST', api: '/api/v1/decisions/SHOP-3001/decline', body: {}, note: 'reason', needsNote: true }] };

function today(o: Partial<ViewOf<'today'>> = {}): ViewOf<'today'> {
  return {
    kind: 'today',
    at: '2026-12-09T17:00:00.000Z',
    sections: ['asks', 'ask', 'programs', 'goals', 'agents', 'upkeep', 'shipped'],
    hidden: [],
    counts: { asks: 3, upkeep: 0, shipped: 1, behind: 1 },
    asks: [{ row: accept.row, stage: accept }],
    questions: ['Why is 1 goal behind pace?'],
    programs: [{ scope: 'shop', name: 'Shop', href: '/program/shop', grade: 'watch', why: '2 asks waiting on people', split: { 'not-started': 3, 'in-progress': 2, done: 5, parked: 0 } }],
    goals: { year: 2026, daysLeft: 22, rows: [{ key: 'SG-1', title: 'Open the shop', href: '/w/shop/work/SG-1', progress: 0.5, pace: 0.94, behind: true }, { key: 'SG-2', title: 'Print the menu', href: '/w/shop/work/SG-2', progress: 0.2, pace: 0.25, behind: false }, { key: 'SG-3', title: 'Find a second oven', href: '/w/shop/work/SG-3', progress: 0.1, behind: false }] },
    agents: { runs: [{ id: 'r1', kind: 'job', who: 'Budget agent', state: 'failed', at: AT, text: 'failed', href: '/runs/r1' }], stopped: 2 },
    upkeep: [{ form: 'freed', n: 2, title: 'are free to start', line: 'SW-1, SW-2', act: 'Start all 2', result: 'each moves to its first step', keys: ['SW-1', 'SW-2'] }],
    shipped: [{ key: 'SW-9', title: 'Cache the prices', href: '/w/shop/work/SW-9' }],
    ...o,
  };
}

const acts = (o: Partial<Acts> = {}): Acts => ({ act: () => undefined, say: () => undefined, refresh: async () => undefined, ...o });

function wire(): { readonly sent: { url: string; method: string; body: unknown }[] } {
  const sent: { url: string; method: string; body: unknown }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { sent };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('Today', () => {
  test("opens on one sentence whose numbers open what they count, then the reader's sections in order", () => {
    const { container } = drawIn(<TodayView view={today()} />);
    const line = container.querySelector('.td-line')!;
    expect(line.textContent).toBe('3 things wait on you, 1 thing shipped today, and 1 goal is behind pace.');
    expect([...line.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/inbox', '#shipped', '#goals']);
    expect([...container.querySelectorAll('.td-sec, .td-askbar')].map((s) => s.id)).toEqual(['asks', 'ask', 'programs', 'goals', 'agents', 'upkeep', 'shipped']);
    // A program reads as a sentence with its health; a goal behind pace says so; a failed run reads failed.
    expect(container.querySelector('.td-ps')!.textContent).toBe('Shop is watch: 2 asks waiting on people');
    expect(container.querySelector('.td-goals li.behind .td-behind')?.textContent).toBe('Behind');
    // Each goal's tick stands at its own period's pace; a goal with no period has none (VAN-3159).
    const ticks = [...container.querySelectorAll('.td-goals li')].map((li) => li.querySelector<HTMLElement>('.td-gbar b')?.style.left ?? null);
    expect(ticks).toEqual(['94%', '25%', null]);
    expect(container.querySelector('.td-runs li[data-state=failed] .td-rs.failed')?.textContent).toBe('Failed');
    expect(container.querySelector('#agents .td-note')?.textContent).toContain('2 agents stopped before finishing');
  });

  test('an ask is cleared in place by an act that needs nothing; one that needs words opens its card', async () => {
    const { sent } = wire();
    let refreshed = 0;
    const said: string[] = [];
    const { container } = drawIn(
      <ActsContext.Provider value={acts({ say: (t) => void said.push(t), refresh: async () => void refreshed++ })}>
        <TodayView view={today()} />
      </ActsContext.Provider>,
    );
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.td-acts button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Accept']);
    expect(container.querySelector('.td-acts a')?.getAttribute('href')).toBe('/inbox?open=record%3ASHOP-3001');
    fireEvent.click(buttons[0]!);
    await settle();
    expect(sent.map((s) => [s.method, s.url])).toEqual([['POST', '/api/v1/decisions/SHOP-3001/accept']]);
    expect([said, refreshed]).toEqual([['SHOP-3001: Accept, done.'], 1]);
  });

  test("an approval only the reader's own sign-in makes opens its page, and sends nothing", () => {
    const { sent } = wire();
    const a = row('approval:orrery/run/r1', { form: 'approval', key: 'orrery/run/r1' });
    const stage: StageView = { form: 'approval', row: a, ask: 'Approve this run?', facts: [], reason: null, elsewhere: null, acts: [{ label: 'Approve in orrery', icon: 'enter', method: 'POST', api: '/api/v1/approvals/act', body: {}, primary: true, href: 'https://catalog.example.com/actions/runs/r1', result: 'with your own sign-in' }] };
    const { container } = drawIn(
      <ActsContext.Provider value={acts()}>
        <TodayView view={today({ asks: [{ row: a, stage }] })} />
      </ActsContext.Provider>,
    );
    expect(container.querySelectorAll('.td-acts button')).toHaveLength(0);
    const link = container.querySelector<HTMLAnchorElement>('.td-acts a.primary')!;
    expect([link.textContent, link.getAttribute('href'), link.getAttribute('target')]).toEqual(['Approve in orrery', 'https://catalog.example.com/actions/runs/r1', '_blank']);
    expect(sent).toHaveLength(0);
  });

  test("hands a question to Sprout, and keeps the reader's arrangement through prefs", async () => {
    const { sent } = wire();
    const { container } = drawIn(<TodayView view={today({ sections: ['asks', 'goals'], hidden: ['ask', 'programs', 'agents', 'upkeep', 'shipped'] })} />);
    expect([...container.querySelectorAll('.td-sec')].map((s) => s.id)).toEqual(['asks', 'goals']);
    const down = container.querySelector<HTMLButtonElement>('[aria-label="Move Clear these first down"]')!;
    fireEvent.click(down);
    await settle();
    expect(sent).toEqual([{ method: 'PUT', url: '/api/v1/me/prefs', body: { 'today.sections': { order: ['goals', 'asks', 'ask', 'programs', 'agents', 'upkeep', 'shipped'], hidden: ['ask', 'programs', 'agents', 'upkeep', 'shipped'] } } }]);
    const show = [...container.querySelectorAll<HTMLInputElement>('.td-arrange input')].find((i) => i.parentElement?.textContent === 'Your programs')!;
    fireEvent.click(show);
    await settle();
    expect(sent[1]!.body).toEqual({ 'today.sections': { order: ['asks', 'goals', 'ask', 'programs', 'agents', 'upkeep', 'shipped'], hidden: ['ask', 'agents', 'upkeep', 'shipped'] } });

    const asking = drawIn(<TodayView view={today()} />);
    fireEvent.click(asking.container.querySelector<HTMLButtonElement>('.td-q')!);
    expect(dock.takeHanded()).toEqual(['Why is 1 goal behind pace?']);
    dock.close();
  });
});
