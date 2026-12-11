import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { MineView } from './mine.tsx';

withDom();

function mine(o: Partial<ViewOf<'mine'>> = {}): ViewOf<'mine'> {
  return {
    kind: 'mine',
    lens: 'when',
    orders: { rows: [], moves: { run: 0, machine: 0, person: 0 } },
    goals: { year: 2026, daysLeft: 22, rows: [{ key: 'SG-1', title: 'Open the shop', href: '/w/shop/work/SG-1', progress: 0.5, pace: 0.94, behind: true }, { key: 'SG-2', title: 'Hire a baker', href: '/w/shop/work/SG-2', progress: 1, behind: false }] },
    columns: [
      { id: 'now', title: 'Now', n: 3, hint: 'needs you, or moving', groups: [{ title: 'Needs you', n: 1, rows: [{ key: 'SW-1', title: 'Cache the prices', href: '/inbox?open=a', where: 'Shop', state: 'Needs your answer', tone: 'ask' }] }], cluster: { n: 2, keys: ['SW-5', 'SW-6'], ask: 'Review these 2 items with me as a set: SW-5, SW-6.' } },
      { id: 'week', title: 'This week', n: 1, hint: 'ready to start', groups: [{ title: 'Ready now', n: 8, rows: [{ key: 'SW-8', title: 'Ship the order', href: '/w/shop/work/SW-8', where: 'Shop', state: 'Open', size: 'M' }] }] },
      { id: 'later', title: 'Later', n: 40, hint: 'not started', groups: [], pile: { total: 40, sample: 10, lacks: { size: 7, area: 9, horizon: 10 }, by: [{ name: 'Shop', n: 10 }], perWeek: 4, ask: 'Help me sort them.' } },
    ],
    ...o,
  };
}

const acts = (o: Partial<Acts> = {}): Acts => ({ act: () => undefined, say: () => undefined, refresh: async () => undefined, ...o });

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  dock.close();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('My work', () => {
  test('shows the goals in one line that opens to every goal against pace, then the columns', () => {
    const { container } = drawIn(<MineView view={mine()} />);
    const line = container.querySelector('.mw-goals summary')!;
    expect(line.textContent).toContain('1 of 2 behind pace');
    expect(line.textContent).toContain('22 days left');
    expect(container.querySelectorAll('.mw-gm i.behind')).toHaveLength(1);
    expect(container.querySelectorAll('.mw-goals .td-goals li')).toHaveLength(2);
    expect([...container.querySelectorAll('.mw-cn')].map((n) => n.textContent)).toEqual(['Now', 'This week', 'Later']);
    expect(container.querySelector('.mw-size')?.textContent).toBe('M');
    expect(container.querySelector('.mw-rest')?.textContent).toBe('7 more');
  });

  test("lists the reader's orders with whose move and the newest log line, open when one waits on them", () => {
    const orders: ViewOf<'mine'>['orders'] = {
      rows: [
        { key: 'ADA-3', title: 'Ship the price cache', href: '/w/ada/work/ADA-3', move: 'machine', class: 'in-progress', goals: { done: 1, total: 2 }, line: { text: 'SW-2 (Show the prices) is next. Open a worker on it on this machine.', at: '2026-12-11T15:00:00Z' } },
        { key: 'ADA-2', title: 'Tidy the menu', href: '/w/ada/work/ADA-2', move: null, class: 'done', goals: { done: 1, total: 1 }, line: null },
      ],
      moves: { run: 0, machine: 1, person: 0 },
    };
    const { container } = drawIn(<MineView view={mine({ orders })} />);
    const fold = container.querySelector<HTMLDetailsElement>('.mw-orders')!;
    expect(fold.open).toBe(true);
    expect(fold.querySelector('summary')?.textContent).toContain('1 waits on your machine');
    expect([...fold.querySelectorAll('.ord-move')].map((n) => n.textContent)).toEqual(['waits on your machine', 'done']);
    expect(fold.querySelector('.ord-sub')?.textContent).toContain('1 of 2 goals done');
    expect(fold.querySelector('.ord-line')?.textContent).toContain('Open a worker on it');
    expect(drawIn(<MineView view={mine()} />).container.querySelector('.mw-orders')).toBeNull();
  });

  test('says what the pile lacks and how long it lasts, and hands the cluster and the pile to Sprout', () => {
    const { container, getByText } = drawIn(<MineView view={mine()} />);
    expect(container.querySelector('.mw-big')?.textContent).toBe('40');
    expect(container.querySelector('.mw-pl')?.textContent).toContain('about 10 weeks');
    expect([...container.querySelectorAll('.mw-lacks .lack dt')].map((n) => n.textContent)).toEqual(['No size', 'No area', 'No when']);
    fireEvent.click(getByText('Review them as a set'));
    fireEvent.click(getByText('Sort them with Sprout'));
    expect(dock.takeHanded()).toEqual(['Review these 2 items with me as a set: SW-5, SW-6.', 'Help me sort them.']);
  });

  test('keeps the lens a person picks, and folds every column but the first', async () => {
    const sent: unknown[] = [];
    let refreshed = 0;
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={acts({ refresh: async () => void refreshed++ })}>
        <MineView view={mine()} />
      </ActsContext.Provider>,
    );
    expect([...container.querySelectorAll('.mw-col')].map((c) => c.getAttribute('data-folded'))).toEqual([null, 'true', 'true']);
    fireEvent.click(container.querySelectorAll('.mw-fold')[1]!);
    expect(container.querySelectorAll('.mw-col')[1]?.getAttribute('data-folded')).toBeNull();
    fireEvent.click(getByText('Whose move'));
    await settle();
    expect([sent, refreshed]).toEqual([[{ 'mine.lens': 'move' }], 1]);
  });
});
