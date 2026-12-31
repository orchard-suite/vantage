import { withDom } from '../testing/dom.ts';
import { dock } from '../frame/dock-store.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { ON_PAGE_PATH, SEEN_HEADER } from '../../../hub/src/web/app-paths.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { builtFor, forgetRelease, heard, updated } from '../lib/release.ts';
import { SeenContext } from '../lib/seen.ts';
import { ItemView } from './item.tsx';
import { api, item } from './item-fixture.ts';

withDom();

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  forgetRelease();
  sessionStorage.clear();
});

function wire(answer: (url: string) => { status: number; body: unknown } = () => ({ status: 200, body: {} })): { url: string; method: string; body: unknown; key: string | null; seen: string | null }[] {
  const sent: { url: string; method: string; body: unknown; key: string | null; seen: string | null }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    // The page says it is being read by itself; these tests hold what a press sends.
    if (url === ON_PAGE_PATH) return new Response('{}', { headers: { 'content-type': 'application/json' } });
    sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('idempotency-key'), seen: new Headers(init.headers).get(SEEN_HEADER) });
    const a = answer(url);
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

function drawWith(m: ItemModel) {
  let refreshed = 0;
  const acts: Acts = { act: () => undefined, create: () => undefined, say: () => undefined, refresh: async () => void refreshed++ };
  const r = drawIn(
    <ActsContext.Provider value={acts}>
      <SeenContext value={7}>
        <ItemView view={{ kind: 'item', item: m }} />
      </SeenContext>
    </ActsContext.Provider>,
  );
  return { ...r, refreshed: () => refreshed };
}

describe('an item', () => {
  test('a file the browser draws opens over the page and pages to the next, any other keeps its download, and the download inside is never taken for a preview', async () => {
    const file = (id: string, name: string, preview?: 'image' | 'text') => ({ name, href: `${api}/files/${id}${preview ? '/view' : ''}`, size: '9 bytes', day: 'today', ...(preview ? { preview } : {}) });
    globalThis.fetch = (async () => new Response('one line of the log')) as unknown as typeof fetch;
    const { container } = drawWith(item({ files: [file('a', 'board.png', 'image'), file('b', 'pack.zip'), file('c', 'build.log', 'text')] }));
    const link = (root: ParentNode, href: string) => root.querySelector(`a[href="${api}/files/${href}"]`)!;
    // The shut list shows its picture small, and a press opens it whole.
    expect(fireEvent.click(link(container, 'a/view').querySelector('img')!)).toBe(false);
    fireEvent.click(document.querySelector('[role=dialog] [aria-label="Close"]')!);
    await settle();
    fireEvent.click(container.querySelector('[aria-controls=files-in]')!);
    // `click` answers false when the page took the click over.
    expect(fireEvent.click(link(container, 'b'))).toBe(true);
    expect(fireEvent.click(link(container, 'a/view'), { metaKey: true })).toBe(true);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(fireEvent.click(link(container, 'a/view'))).toBe(false);
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('board.png1 of 2');
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    await settle();
    expect(dialog.textContent).toContain('build.log2 of 2');
    expect(dialog.querySelector('pre')!.textContent).toBe('one line of the log');
    expect(fireEvent.click(link(dialog, 'c'))).toBe(true);
    fireEvent.click(dialog.querySelector('[aria-label="Close"]')!);
    await settle();
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });

  test('a move that needs no note goes at once; one that needs a note opens its form and sends it', async () => {
    const sent = wire();
    const { container, refreshed } = drawWith(item());
    const press = (label: string) => fireEvent.click([...container.querySelectorAll('.nw-acts > button')].find((b) => b.textContent === label)!);
    press('Submit');
    await settle();
    expect(sent).toMatchObject([{ url: `${api}/move`, method: 'POST', body: { to: 'review' } }]);
    expect(sent[0]!.key).toBeTruthy();
    expect(refreshed()).toBe(1);
    // A move aside sits in the card's menu, not among its buttons.
    fireEvent.click([...container.querySelectorAll('.nw-menu [role=menuitem]')].find((b) => b.textContent === 'Drop')!);
    const form = container.querySelector('form.it-note')!;
    expect((form.querySelector('input[name=note]') as HTMLInputElement).required).toBe(true);
    fireEvent.change(form.querySelector('input[name=note]')!, { target: { value: 'Not needed after all' } });
    fireEvent.submit(form);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/move`, body: { to: 'dropped', note: 'Not needed after all' } });
    expect(container.querySelector('form.it-note')).toBeNull();
  });

  test('a press refused because the item moved on is one line in the place of the bar on a stopped page, and the note typed is there after the reload it offers', async () => {
    const say = 'The plan changed since you opened this page, so your approval was not sent.';
    const sent = wire(() => ({ status: 409, body: { error: say, details: { say, moved: true } } }));
    const drop = (root: HTMLElement) => fireEvent.click([...root.querySelectorAll('.nw-menu [role=menuitem]')].find((b) => b.textContent === 'Drop')!);
    const { container, unmount } = drawWith(item());
    drop(container);
    fireEvent.change(container.querySelector('input[name=note]')!, { target: { value: 'Not needed after all' } });
    fireEvent.submit(container.querySelector('form.it-note')!);
    await settle();
    // A page that updates reads itself again, so it asks for no reload and keeps its bar.
    expect(sent[0]!.seen).toBe('7');
    expect(container.querySelector('.nw-moved .alert.warn')?.textContent).toBe(say);
    expect(container.querySelector('.nw.behind')).toBeNull();
    act(() => {
      builtFor('1.0.0', { pages: {}, frame: 'f1' });
      heard('1.1.0');
      updated('page', false);
    });
    expect(container.querySelector('.nw.behind .nw-moved .alert-act')?.textContent).toBe('Reload');
    expect(container.querySelectorAll('.alert')).toHaveLength(1);
    expect(container.querySelector('.kept-note')?.textContent).toBe('Your note is kept, and is still here after you reload.');
    unmount();
    expect(drawWith(item()).container.querySelector<HTMLInputElement>('input[name=note]')?.value).toBe('Not needed after all');
  });
});

describe("an item's sections", () => {
  test('a writer ticks a criterion with its evidence, or opens a met one again', async () => {
    const sent = wire();
    const { container } = drawWith(item({ criteria: { words: '1 of 2 met', rows: [{ n: 1, text: 'It warms.', line: { html: 'It warms.' }, met: { html: 'commit abc1234, 2026-12-01' } }, { n: 2, text: 'It expires.', line: { html: 'It expires.' } }] } }));
    fireEvent.click([...container.querySelectorAll('#done-when button')].find((b) => b.textContent === 'Open again')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/ticks`, body: { criterion: 1, open: true } });
    fireEvent.click([...container.querySelectorAll('#done-when button')].find((b) => b.textContent === 'Mark a line met')!);
    const tick = container.querySelector('form.work-tick')!;
    expect([...tick.querySelectorAll('select[name=line] option')].map((o) => o.textContent)).toEqual(['2. It expires.']);
    fireEvent.change(tick.querySelector('select[name=kind]')!, { target: { value: 'check' } });
    fireEvent.change(tick.querySelector('input[name=value]')!, { target: { value: 'ci green' } });
    fireEvent.submit(tick);
    await settle();
    expect(sent[1]).toMatchObject({ url: `${api}/ticks`, body: { criterion: 2, check: 'ci green' } });
  });

  test('a proposal accepts only the changes left ticked, on its move card', async () => {
    const sent = wire();
    const cards = [{ id: 'c1', kind: 'field' as const, key: 'SW-1', title: 'Cache prices', field: 'horizon', from: 'now', to: 'next' }, { id: 'c2', kind: 'new' as const, title: 'Warm the cache', where: 'Shop work' }];
    const view = { reason: 'The cache slipped.', evidence: [], gone: [], stale: [], changes: [{ id: 'c1', line: 'SW-1 horizon: now → next' }, { id: 'c2', line: 'new item' }], cards, lenses: [{ name: 'milestones', lines: ['M-1 on track → at risk'] }] };
    const moves = [{ to: 'accepted', label: 'Accept, to Accepted', button: 'Accept', note: 'none' as const, way: 'on' as const }];
    const { container } = drawWith(item({ state: { ...item().state, moves }, proposal: { view, open: true, ask: 'Make these 2 changes to the plan?', cards } }));
    expect([...container.querySelectorAll('.ic-move button')].filter((b) => b.textContent === 'Accept')).toHaveLength(0);
    fireEvent.click(container.querySelector('input[aria-label="Accept: Warm the cache"]')!);
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Accept 1 of 2')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: `${api}/move`, body: { accept: ['c1'] } });
    expect(container.querySelector('.ip-lens h3')?.textContent).toBe('Milestones');
  });

  test('a person sets the day it starts and the day it is due in one act, and clears one by leaving it empty (VAN-3140)', async () => {
    const sent = wire();
    const { container } = drawWith(item({ days: { start: '2026-12-10', due: '2026-12-18', edit: true } }));
    // Its days are detail on demand (VAN-5084): they sit in the side column's fold.
    const unfold = (c: Element) => {
      const shut = c.querySelector('#more .fo-b[aria-expanded="false"]');
      if (shut) fireEvent.click(shut);
    };
    unfold(container);
    const chip = [...container.querySelectorAll('button.it-fact-btn')].find((b) => b.textContent === 'Starts 2026-12-10, Due 2026-12-18')!;
    fireEvent.click(chip);
    const form = container.querySelector('form.it-days')!;
    fireEvent.change(form.querySelector('input[name=start]')!, { target: { value: '2026-12-11' } });
    fireEvent.change(form.querySelector('input[name=due]')!, { target: { value: '' } });
    fireEvent.submit(form);
    await settle();
    // Opening the fold is remembered, which is a write of its own.
    expect(sent.filter((s) => s.url === '/api/v1/items').map((s) => [s.method, s.body])).toEqual([['PUT', { item: 'SW-4', labels: { start: '2026-12-11', due: null } }]]);
    // A reader who may not set them sees the days, and no form.
    const read = drawIn(<ItemView view={{ kind: 'item', item: item({ days: { due: '2026-12-18', edit: false } }) }} />).container;
    unfold(read);
    expect([...read.querySelectorAll('.ic-fact > dd')].map((c) => c.textContent)).toContain('Due 2026-12-18');
    expect(read.querySelector('button.it-fact-btn')).toBeNull();
  });

});

