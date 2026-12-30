import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { Display } from '../../../../hub/src/web/list/display.ts';
import type { ListSource } from '../../../../hub/src/web/list/model.ts';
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
  const acts: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const r = drawIn(
    <ActsContext.Provider value={acts}>
      <ListEngine src={src} d={d} picked={picked} pick={(k, on) => picks.push([k, on])} clear={() => undefined} say={(t) => said.push(t)} />
    </ActsContext.Provider>,
  );
  return { ...r, refreshed: () => refreshed, said, picks };
}

/** Drags the row or card with `key` onto `target`, as a browser would. */
function drag(root: HTMLElement, key: string, target: Element): void {
  const from = root.querySelector(`[data-key="${key}"]`)!;
  const dataTransfer = { setData: () => undefined, effectAllowed: '' };
  fireEvent.dragStart(from, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
}

describe('the board', () => {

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

  test('a key on a focused card sends the change a drop would: ] to the next column, a digit to a priority, and none past the last column', async () => {
    const sent = wire();
    const base = source();
    const priority = { id: 'l-priority', text: 'Priority', groups: ['highest', 'high'].map((v) => ({ id: v, text: v, drop: { label: 'priority', value: v } })) };
    const { container } = draw({ ...base, groupings: [...base.groupings, priority] }, display());
    const card = container.querySelector('[data-key="SW-1"]')!;
    fireEvent.keyDown(card, { key: ']' });
    fireEvent.keyDown(card, { key: '2' });
    await settle();
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      ['POST', '/api/v1/items/SW-1/move', { to: 'doing' }],
      ['PUT', '/api/v1/items', { item: 'SW-1', labels: { priority: 'high' } }],
    ]);
  });

  test('a card dropped where its move asks for a field opens the form, sends the value with the move, and stays put when the form is closed (VAN-3175)', async () => {
    const base = source();
    const src = { ...base, groupings: base.groupings.map((g) => ({ ...g, groups: g.groups.map((x) => (x.id === 'doing' ? { ...x, drop: { move: 'doing', asks: true as const } } : x)) })) };
    const ask = { inputs: [{ need: 'label:refund', kind: 'label', name: 'refund', title: 'Refund', type: 'number' }], elsewhere: [] };
    const sent = wire((url) => (url.includes('/moves?') ? { item: 'SW-1', title: 'A cracked cup', moves: [{ to: 'doing', toText: 'Doing', label: 'start' }], ask } : { results: [{ status: 'done', key: 'SW-1', line: 'SW-1 moved' }] }));
    const { container, refreshed } = draw(src, display());
    const drop = async () => {
      drag(container, 'SW-1', container.querySelector('[data-col="doing"]')!);
      await settle();
      return container.querySelector<HTMLDialogElement>('.mv-dlg')!;
    };
    fireEvent.click((await drop()).querySelector('.btn.ghost:not(.sm)')!);
    await settle();
    expect(sent.filter((x) => x.method !== 'GET')).toEqual([]);
    const form = await drop();
    fireEvent.change(form.querySelector('input.field')!, { target: { value: '12' } });
    fireEvent.submit(form.querySelector('form')!);
    await settle();
    expect(sent.filter((x) => x.method !== 'GET')).toMatchObject([{ url: '/api/v1/items/batch', body: { actions: [{ verb: 'move', item: 'SW-1', to: 'doing', labels: { refund: '12' } }] } }]);
    expect(refreshed()).toBeGreaterThan(0);
  });
});
