import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import type { StageView } from '../../../hub/src/web/desk-stage-model.ts';
import type { TodayAsk, WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { NO_WEIGHT } from '../../../hub/src/desk/weight.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { TodayView } from './today.tsx';

withDom();

const AT = new Date(Date.now() - 3_600_000).toISOString();

const row = (id: string, o: Partial<DeskRow> = {}): DeskRow => ({ id, lane: 'decide', form: 'record', key: id.split(':')[1]!, keyHref: '/', title: `Title of ${id}`, what: 'record', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', at: AT, href: '/', weight: NO_WEIGHT, ...o });

const accept: StageView = { form: 'record', row: row('record:SHOP-3001'), ask: 'Accept this record?', lead: 'Prices are cached', rest: null, position: null, changes: [], acts: [{ label: 'Accept', icon: 'check', method: 'POST', api: '/api/v1/decisions/SHOP-3001/accept', body: {}, primary: true }, { label: 'Decline', icon: 'close', method: 'POST', api: '/api/v1/decisions/SHOP-3001/decline', body: {}, note: 'reason', needsNote: true }] };

const GOALS = { year: 2026, daysLeft: 22, rows: [{ key: 'SG-1', title: 'Open the shop', href: '/w/shop/work/SG-1', progress: 0.5, pace: 0.94, behind: true }, { key: 'SG-2', title: 'Print the menu', href: '/w/shop/work/SG-2', progress: 0.2, pace: 0.25, behind: false }, { key: 'SG-3', title: 'Find a second oven', href: '/w/shop/work/SG-3', progress: 0.1, behind: false }] };

function widgets(asks: readonly TodayAsk[] = [{ row: accept.row, stage: accept }]): WidgetSlot[] {
  return [
    { kind: 'asks', size: 'm', place: 'main', data: { rows: asks, shown: 5, total: 3, lanes: { approve: 1, answer: 0, decide: 2, do: 0 } } },
    { kind: 'sprout', size: 'm', place: 'main', data: { questions: ['Why is 1 goal behind pace?'] } },
    { kind: 'agents', size: 'm', place: 'side', data: { runs: [{ id: 'r1', kind: 'job', who: 'Budget agent', state: 'failed', at: AT, text: 'failed', href: '/runs/r1' }], total: 3, working: 0, waiting: 0, stopped: 2, failed: 1 } },
    { kind: 'goals', size: 'm', place: 'side', data: GOALS },
    { kind: 'upkeep', size: 's', place: 'side', data: { batches: [{ form: 'freed', n: 2, title: 'are free to start', line: 'SW-1, SW-2', act: 'Start all 2', result: 'each moves to its first step', keys: ['SW-1', 'SW-2'] }] } },
    { kind: 'shipped', size: 's', place: 'side', data: { rows: [{ key: 'SW-9', title: 'Cache the prices', href: '/w/shop/work/SW-9' }], hours: Array.from({ length: 24 }, (_, h) => (h === 10 ? 1 : 0)) } },
    { kind: 'programs', size: 's', place: 'side', data: { rows: [{ scope: 'shop', name: 'Shop', href: '/program/shop', grade: 'watch', why: '2 asks waiting on people', split: { 'not-started': 3, 'in-progress': 2, done: 5, parked: 0 } }] } },
  ];
}

function today(o: Partial<ViewOf<'today'>> = {}): ViewOf<'today'> {
  return { kind: 'today', at: '2026-12-09T17:00:00.000Z', counts: { asks: 3, upkeep: 0, shipped: 1, behind: 1, goals: 3, stopped: 0, risk: 0 }, widgets: widgets(), hidden: ['day'], tabs: { own: [], shared: [], hidden: [], spaces: [] }, ...o };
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
  test('opens on one line whose numbers open what they count, then the widgets in their places', () => {
    const { container } = drawIn(<TodayView view={today()} />);
    const line = container.querySelector('.td-facts')!;
    expect([...line.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['3wait on you', '#asks'],
      ['1shipped', '#shipped'],
      ['1goal behind', '#goals'],
    ]);
    expect([...container.querySelectorAll('.td-main > .wg')].map((s) => s.id)).toEqual(['asks', 'ask']);
    // Today is the first tab; with no dashboard yet, the plus makes one.
    expect([...container.querySelectorAll('.vtabs a')].map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([['Today', 'page']]);
    expect(container.querySelector('.hb-new summary')!.getAttribute('aria-label')).toBe('New dashboard');
    expect([...container.querySelectorAll('.td-side > .wg')].map((s) => s.id)).toEqual(['agents', 'goals', 'upkeep', 'shipped', 'programs']);
    // A program that needs the reader says so in its sentence; a goal behind pace says so; a failed run reads failed.
    expect(container.querySelector('#programs .wg-sum')!.textContent).toBe('needs a look: Shop is on watch, 2 asks waiting on people.');
    expect(container.querySelector('#goals .wg-n')?.textContent).toBe('1');
    expect(container.querySelector('.td-goals li.behind .td-behind')?.textContent).toBe('Behind');
    // Each goal's tick stands at its own period's pace; a goal with no period has none (VAN-3159).
    const ticks = [...container.querySelectorAll('.td-goals li')].map((li) => li.querySelector<HTMLElement>('.td-gbar b')?.style.left ?? null);
    expect(ticks).toEqual(['94%', '25%', null]);
    expect(container.querySelector('.wg-runs li.rs-failed .wg-rs')?.textContent).toBe('Failed');
    // Each count is over every run since yesterday; the rest of the runs is a link to Agents.
    expect(container.querySelector('#agents .wg-sum')?.textContent).toBe('1 failed and 2 stopped.');
    expect(container.querySelector('#agents a.wg-all')?.textContent).toBe('2 more runs on Agents');
  });

  test('the line names what is on fire, agents stopped and programs that need a look, each opening its widget or its page', () => {
    const base = today();
    const shown = drawIn(<TodayView view={today({ counts: { ...base.counts, stopped: 2, risk: 1 } })} />).container;
    expect([...shown.querySelectorAll('.td-facts a.warn')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['1goal behind', '#goals'],
      ['2agents stopped', '#agents'],
      ['1program needs a look', '#programs'],
    ]);
    const hid = drawIn(<TodayView view={today({ counts: { ...base.counts, stopped: 1, risk: 2 }, widgets: base.widgets.filter((w) => w.kind !== 'agents' && w.kind !== 'programs'), hidden: ['day', 'agents', 'programs'] })} />).container;
    expect([...hid.querySelectorAll('.td-facts a.warn')].slice(1).map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['1agent stopped', '/floor'],
      ['2programs need a look', '/map'],
    ]);
  });

  test('a question in the queue opens its form under its row, and the next ask with a question opens in the Inbox from its line', () => {
    const card = { id: 'q1', header: 'Cache life', text: '**Should the cache live a week?**', choices: [{ label: 'A day', line: 'Prices stay fresh.' }, { label: 'A week', line: 'The fewest calls.' }], multi: false, api: '/api/v1/items/SW-1/answer' };
    const ask = (key: string): TodayAsk => {
      const r = row(`item:${key}`, { lane: 'answer', form: 'question' });
      return { row: r, stage: { ask: 'Can you answer this?', form: 'question', row: r, card: { ...card, api: `/api/v1/items/${key}/answer` }, by: { kind: 'person', name: 'bob@example.com' }, at: AT, item: { key, title: 'Cache the prices', state: 'Building', href: `/w/shop/work/${key}`, owner: 'user@example.com', holders: [], excerpt: '', done: [], history: null }, note: null, acts: [], end: { where: 'person', line: 'bob@example.com asked this.' }, closed: [] } };
    };
    const { container } = drawIn(<TodayView view={today({ widgets: widgets([ask('SW-1'), ask('SW-2')]) })} />);
    expect(container.querySelector('.ak-next .ak-open')?.getAttribute('href')).toContain('/inbox');
    expect(container.querySelector('.ak-next .ak-acts')).toBeNull();
    const queued = container.querySelector('.ak-row')!;
    expect(queued.querySelector('.iq')).toBeNull();
    fireEvent.click([...queued.querySelectorAll('button')].find((b) => b.textContent === 'Answer')!);
    expect(queued.querySelector('.iq')).not.toBeNull();
  });

  test('agents that stopped are the number, and the widget opens on them first', () => {
    const { container } = drawIn(<TodayView view={today({ widgets: widgets().map((w) => (w.kind === 'agents' ? { ...w, size: 's' as const } : w)) })} />);
    expect(container.querySelector('#agents .wg-n')?.textContent).toBe('3');
    expect(container.querySelector('#agents .wg-n.warn')).not.toBeNull();
    expect(container.querySelector('#agents .wg-runs li')?.className).toBe('rs-failed');
  });

  test('a small instrument opens in place to show its list, and keeps nothing', () => {
    const { sent } = wire();
    const { container } = drawIn(<TodayView view={today()} />);
    expect(container.querySelector('#upkeep .wg-body')).toBeNull();
    fireEvent.click(container.querySelector('[aria-label="Show more of Tidy up"]')!);
    expect(container.querySelector('#upkeep .ib-batch')?.textContent).toContain('are free to start');
    expect(sent).toHaveLength(0);
  });

  test('the next ask is cleared in place by an act that needs nothing; one that needs words opens its card', async () => {
    const { sent } = wire();
    let refreshed = 0;
    const said: string[] = [];
    const { container } = drawIn(
      <ActsContext.Provider value={acts({ say: (t) => void said.push(t), refresh: async () => void refreshed++ })}>
        <TodayView view={today()} />
      </ActsContext.Provider>,
    );
    const next = container.querySelector('.ak-next')!;
    expect(next.querySelector('.ak-k')?.textContent).toContain('Next of 3');
    const buttons = [...next.querySelectorAll<HTMLButtonElement>('.ak-acts button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Accept']);
    expect(next.querySelector('.ak-acts a')?.getAttribute('href')).toBe('/inbox?open=record%3ASHOP-3001');
    fireEvent.click(buttons[0]!);
    await settle();
    expect(sent.map((s) => [s.method, s.url])).toEqual([['POST', '/api/v1/decisions/SHOP-3001/accept']]);
    expect([said, refreshed]).toEqual([['SHOP-3001: Accept, done.'], 1]);
  });

  test("an approval only the reader's own sign-in makes opens its page, and sends nothing", () => {
    const { sent } = wire();
    const a = row('approval:orrery/run/r1', { form: 'approval', key: 'orrery/run/r1', lane: 'approve' });
    const stage: StageView = { form: 'approval', row: a, ask: 'Approve this run?', facts: [], reason: null, elsewhere: null, acts: [{ label: 'Approve in orrery', icon: 'enter', method: 'POST', api: '/api/v1/approvals/act', body: {}, primary: true, href: 'https://catalog.example.com/actions/runs/r1', result: 'with your own sign-in' }] };
    const { container } = drawIn(
      <ActsContext.Provider value={acts()}>
        <TodayView view={today({ widgets: widgets([{ row: a, stage }]) })} />
      </ActsContext.Provider>,
    );
    expect(container.querySelectorAll('.ak-acts button')).toHaveLength(0);
    const link = container.querySelector<HTMLAnchorElement>('.ak-acts a.primary')!;
    expect([link.textContent, link.getAttribute('href'), link.getAttribute('target')]).toEqual(['Approve in orrery', 'https://catalog.example.com/actions/runs/r1', '_blank']);
    expect(sent).toHaveLength(0);
  });

  test('the queue under the next ask filters by lane, and sends the rest to the Inbox', () => {
    const rows = [accept.row, row('record:SHOP-3002'), row('approval:a1', { form: 'approval', lane: 'approve', key: 'a1' })].map((r) => ({ row: r }));
    const { container } = drawIn(<TodayView view={today({ widgets: widgets(rows) })} />);
    expect([...container.querySelectorAll('.ak-row')].map((r) => r.getAttribute('data-row'))).toEqual(['record:SHOP-3002', 'approval:a1']);
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.ak-lane')].find((b) => b.textContent?.startsWith('Approve'))!);
    expect([...container.querySelectorAll('.ak-row')].map((r) => r.getAttribute('data-row'))).toEqual(['approval:a1']);
  });

  test('customizing hides a widget, sizes one, and shows a hidden one again, through prefs; Sprout takes a question', async () => {
    const { sent } = wire();
    const { container } = drawIn(<TodayView view={today()} />);
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.td-line button')].find((b) => b.textContent === 'Customize')!);
    fireEvent.click(container.querySelector('#programs .wg-ed .btn')!);
    await settle();
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('#goals [role=radio]')].find((b) => b.textContent === 'Small')!);
    await settle();
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.td-hid button')].find((b) => b.textContent === 'Your day')!);
    await settle();
    const sizes = { asks: 'm', sprout: 'm', agents: 'm', goals: 'm', upkeep: 's', shipped: 's', programs: 's' };
    expect(sent.map((s) => s.body)).toEqual([
      { 'today.widgets': { hidden: ['day', 'programs'], sizes } },
      { 'today.widgets': { hidden: ['day'], sizes: { ...sizes, goals: 's' } } },
      { 'today.widgets': { hidden: [], sizes } },
    ]);
    // Undo puts back what the page held before the last change.
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.td-edit button')].find((b) => b.textContent === 'Undo')!);
    await settle();
    expect(sent.at(-1)?.body).toEqual({ 'today.widgets': { hidden: ['day'], sizes } });
    expect([...container.querySelectorAll<HTMLButtonElement>('.td-edit button')].some((b) => b.textContent === 'Undo')).toBe(false);
    fireEvent.click(container.querySelector<HTMLButtonElement>('.tw-q')!);
    expect(dock.takeHanded()).toEqual(['Why is 1 goal behind pace?']);
    dock.close();
  });
});
