import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { Display } from '../../../../hub/src/web/list/display.ts';
import type { ListSource } from '../../../../hub/src/web/list/model.ts';
import type { RoadmapBundle } from '../../../../viewer/src/roadmap/entry.ts';
import { drawIn } from '../../testing/frame.tsx';
import { ActsContext, type Acts } from '../../lib/acts.tsx';
import { ListEngine } from './engine.tsx';
import { display, source } from './fixture.ts';
import { settle, wire, withWire } from '../../testing/wire.ts';

withDom();
withWire();

const real = globalThis.prompt;
afterEach(() => {
  globalThis.prompt = real;
});



function draw(src: ListSource, d: Display, picked: ReadonlySet<string> = new Set()) {
  let refreshed = 0;
  const said: string[] = [];
  const picks: [string, boolean][] = [];
  const acts: Acts = { act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const r = drawIn(
    <ActsContext.Provider value={acts}>
      <ListEngine src={src} d={d} picked={picked} pick={(k, on) => picks.push([k, on])} clear={() => undefined} say={(t) => said.push(t)} />
    </ActsContext.Provider>,
  );
  return { ...r, refreshed: () => refreshed, said, picks };
}

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

/** Drags the row or card with `key` onto `target`, as a browser would. */
function drag(root: HTMLElement, key: string, target: Element): void {
  const from = root.querySelector(`[data-key="${key}"]`)!;
  const dataTransfer = { setData: () => undefined, effectAllowed: '' };
  fireEvent.dragStart(from, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
}

describe('the board', () => {
  test('a column per state with its count, its limit marked when past it, its note, and a set-aside column folded', () => {
    const { container } = draw(source(), display());
    const cols = [...container.querySelectorAll('.bd > [data-col]')];
    expect(cols.map((c) => [c.getAttribute('data-col'), c.querySelector('.bd-h b')?.textContent, c.querySelector('.bd-h .n')?.textContent])).toEqual([
      ['open', 'Open', '2'],
      ['doing', 'Doing', '1'],
      ['done', 'Done', '1'],
      ['waiting', 'Waiting', '0'],
    ]);
    const doing = container.querySelector('[data-col="doing"]')!;
    expect(doing.className).toContain('bd-over');
    expect(doing.querySelector('.bd-lim')?.getAttribute('title')).toBe('2 in flight, limit 1: past its limit');
    expect(container.querySelector('[data-col="done"] .bd-note')?.textContent).toBe('Holds Done, Dropped');
    expect(container.querySelector('[data-col="waiting"]')?.tagName).toBe('DETAILS');
    expect(texts(container.querySelector('[data-col="open"]')!, '.bd-card .ls-t')).toEqual(['Shoppers check out fast', 'Refunds settle the same day']);
    expect(texts(container, '.bd-tabs [role=tab] .lb')).toEqual(['Open', 'Doing', 'Done', 'Waiting']);
  });

  test('a card dropped on another column moves it there, then the page reads again', async () => {
    const sent = wire();
    const { container, refreshed } = draw(source(), display());
    drag(container, 'SW-1', container.querySelector('[data-col="doing"]')!);
    await settle();
    expect(sent).toMatchObject([{ url: '/api/v1/items/SW-1/move', method: 'POST', body: { to: 'doing' } }]);
    expect(refreshed()).toBe(1);
  });

  test('a card dropped on a card in another column moves it and puts it in its place', async () => {
    const sent = wire();
    const { container } = draw(source(), display());
    drag(container, 'SW-3', container.querySelector('[data-key="SW-2"]')!);
    await settle();
    expect(sent.map((s) => [s.method, s.url])).toEqual([
      ['POST', '/api/v1/items/SW-3/move'],
      ['PUT', '/api/v1/items'],
    ]);
    expect(sent[1]!.body).toMatchObject({ item: 'SW-3', place: {} });
  });

  test("a column's plus makes an item and moves it to the column's state; a list with no add offers none", async () => {
    const sent = wire((url) => (url === '/api/v1/items' ? { key: 'SW-9' } : {}));
    globalThis.prompt = () => 'Price the basket';
    const { container, refreshed } = draw(source(), display());
    fireEvent.click(container.querySelector('[data-col="doing"] .bd-add')!);
    await settle();
    expect(sent).toMatchObject([
      { url: '/api/v1/items', method: 'PUT', body: { kind: 'SW', title: 'Price the basket', labels: {} } },
      { url: '/api/v1/items/SW-9/move', method: 'POST', body: { to: 'doing' } },
    ]);
    expect(refreshed()).toBe(1);
    const { add: _, ...read } = source();
    const { container: c2 } = draw({ ...read, author: false }, display());
    expect(c2.querySelector('.bd-add')).toBeNull();
  });

  test("in swimlanes, a lane per size with a cell per column, and a cell's plus carries the column and the lane", async () => {
    const sent = wire((url) => (url === '/api/v1/items' ? { key: 'SW-9' } : {}));
    globalThis.prompt = () => 'Price the basket';
    const { container } = draw(source(), display({ lanes: 'l-size' }));
    expect(container.querySelector('.bd.bd-lanes')).not.toBeNull();
    expect(texts(container, '.bd-lane-h b')).toEqual(['S', 'M', 'L']);
    expect(container.querySelectorAll('.bd-cell')).toHaveLength(12);
    fireEvent.click(container.querySelector('[aria-label="Add an item to Open, S"]')!);
    await settle();
    expect(sent[0]).toMatchObject({ method: 'PUT', body: { kind: 'SW', labels: { size: 'S' } } });
    expect(sent).toHaveLength(1);
  });
});

describe('the other views', () => {
  test('a list draws a section per group, or one plain list grouped by none', () => {
    const { container } = draw(source(), display({ view: 'list' }));
    expect(texts(container, '.ls-list .ls-gh b')).toEqual(['Open', 'Doing', 'Done']);
    expect(container.querySelectorAll('.ls-row')).toHaveLength(4);
    const { container: flat } = draw(source(), display({ view: 'list', group: 'nothing' }));
    expect(flat.querySelector('.ls-gh')).toBeNull();
    expect(flat.querySelectorAll('.ls-row')).toHaveLength(4);
  });

  test('a backlog numbers its rows across its groups, and only an author in hand order gets a grip', () => {
    const { container } = draw(source(), display({ view: 'backlog' }));
    expect(texts(container, '.ls-num')).toEqual(['1', '2', '3', '4']);
    expect(container.querySelectorAll('.ls-grip .grip')).toHaveLength(3);
    expect(texts(container, '.ls-backlog summary .muted')).toContain('Drag to rank.');
    const { container: read } = draw(source({ author: false }), display({ view: 'backlog' }));
    expect(read.querySelector('.grip')).toBeNull();
    expect(read.querySelector('[draggable]')).toBeNull();
  });

  test('a table heads a column per property shown, marks the order, and a box per row when it picks', () => {
    const { container } = draw(source(), display({ view: 'table', order: 'l-size' }));
    expect(texts(container, '[role=columnheader]')).toEqual(['Key', 'Title', 'Size', 'Owner']);
    expect(container.querySelector('[aria-sort]')?.textContent).toBe('Size');
    expect(container.querySelectorAll('[role=row] .wb-pick')).toHaveLength(4);
    const { container: none } = draw(source({ pick: false }), display({ view: 'table' }));
    expect(none.querySelector('.wb-pick')).toBeNull();
  });

  test('a tree puts each part under its parent and folds it away', () => {
    const { container } = draw(source(), display({ view: 'tree' }));
    const depth = (k: string) => container.querySelector(`[data-key="${k}"]`)?.getAttribute('data-depth');
    expect([depth('SW-1'), depth('SW-2'), depth('SW-3')]).toEqual(['0', '1', '0']);
    fireEvent.click(container.querySelector('[aria-label="Fold the parts of SW-1"]')!);
    expect((container.querySelector('[data-key="SW-2"]') as HTMLElement).hidden).toBe(true);
    fireEvent.click(container.querySelector('.tr-tools .btn')!);
    expect((container.querySelector('[data-key="SW-2"]') as HTMLElement).hidden).toBe(false);
  });

  test('the timeline mounts the roadmap surface and takes it down on leaving, and an empty list says so in its own words', async () => {
    const mounted: { look: string; csrf?: string }[] = [];
    let down = 0;
    const w = window as unknown as { vantageRoadmap?: RoadmapBundle };
    w.vantageRoadmap = {
      mount: (_el, o) => {
        mounted.push(o);
        return () => void down++;
      },
    };
    const { container, unmount } = draw(source(), display({ view: 'timeline' }));
    await settle();
    expect(container.querySelector('.rm-mount')).not.toBeNull();
    expect(container.querySelector('.work-split')).toBeNull();
    expect(mounted).toMatchObject([{ look: 'timeline', kind: 'SW' }]);
    unmount();
    expect(down).toBe(1);
    delete w.vantageRoadmap;
    const { container: empty } = draw(source({ rows: [], total: 0 }), display());
    expect(empty.querySelector('.none-here')?.innerHTML).toBe('<b>Nothing matches.</b> Clear the filter.');
  });
});

describe('a row under the hand', () => {
  test('a click opens it in the peek, Esc closes it, and a box picks it without opening', async () => {
    const sent = wire();
    const { container, picks } = draw(source(), display({ view: 'list' }));
    fireEvent.click(container.querySelector('[data-key="SW-2"] .ls-t')!);
    await settle();
    expect(container.querySelector('.work-split')?.className).toContain('peek-on');
    expect(container.querySelector('[data-key="SW-2"]')?.getAttribute('aria-current')).toBe('true');
    expect(container.querySelector('.peek a.btn')?.getAttribute('href')).toBe('/w/shop/work/SW-2');
    expect(sent.map((s) => s.url)).toEqual(['/w/shop/work/SW-2']);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('.work-split')?.className).not.toContain('peek-on');
    fireEvent.click(container.querySelector('[data-key="SW-3"] .wb-pick')!);
    expect(picks).toEqual([['SW-3', true]]);
    expect(container.querySelector('.work-split')?.className).not.toContain('peek-on');
  });
});

describe('Focus', () => {
  const focus: ListSource['focus'] = {
    sections: [
      { id: 'yours', title: 'Waiting on you', keys: ['SW-3'], total: 7, all: '/', asks: { 'SW-3': 'Which bank settles it?' } },
      { id: 'moving', title: 'Moving now', keys: ['SW-2'], total: 1, all: '/w/shop?tab=work&view=list&query=class%3A+in-progress' },
      { id: 'up', title: 'Not started', keys: [], total: 0 },
    ],
    shelf: [{ text: 'done', n: 325, href: '/w/shop?tab=work&view=list&query=class%3A+done', done: true }],
  };

  test('shows what waits on you with what it asks, what moves, and the rest as counts, each linking to all of it', () => {
    const { container } = draw(source({ focus }), display({ view: 'focus' }));
    expect(texts(container, '.fc-sec > h2')).toEqual(['Waiting on you7', 'Moving now1', 'Not started0']);
    expect(container.querySelector('.fc-yours .ls-row')?.getAttribute('data-key')).toBe('SW-3');
    expect(container.querySelector('.fc-yours .ls-row')?.textContent).toContain('Which bank settles it?');
    expect(container.querySelector('.fc-yours .fc-all')?.textContent).toBe('All 7 on your Desk');
    expect(container.querySelector('.fc-moving .fc-all')).toBeNull();
    expect(container.querySelector('.fc-up .fc-none')?.textContent).toBe('Nothing waits to start.');
    expect(texts(container, '.fc-shelf a')).toEqual(['325done']);
    // A row opens in the peek like any other.
    fireEvent.click(container.querySelector('.fc-moving .ls-row')!);
    expect(container.querySelector('.work-split')?.className).toContain('peek-on');
  });
});
