/** A newer copy of the page being read keeps the reader's place; another page opens at its top. */
import { expect, test } from 'bun:test';
import type { BundleView } from './bundle.ts';
import { withDom } from './test-dom.ts';

withDom();

const page = (id: string, html: string): BundleView => ({
  id,
  title: id,
  kind: 'doc',
  svg: '',
  width: 0,
  height: 0,
  boxes: [],
  edges: [],
  metrics: { score: 100, crossings: 0, notes: [] },
  doc: { html, headings: [], nodes: [], figures: [] },
});

async function reader() {
  const { Reader } = await import('./reader.ts');
  const area = document.createElement('div');
  document.body.append(area);
  const r = new Reader({ area, titles: area, root: area, views: () => [], picture: () => undefined, name: () => undefined, drawn: () => undefined, select: () => undefined, light: () => undefined, narrow: () => true, resized: () => undefined });
  const scroll = area.querySelector<HTMLElement>('.v-read-scroll')!;
  return { r, scroll };
}

test('a live edit to the page being read keeps the reader where they scrolled, and another page opens at its top', async () => {
  // a live edit to the page being read keeps the reader where they scrolled
  {
    const { r, scroll } = await reader();
    r.show(page('runbook', '<p>Berth four lights turn on at dusk.</p>'));
    scroll.scrollTop = 480;
    r.show(page('runbook', '<p>Berth four lights turn on at dusk.</p><p>Ada checked the timer.</p>'));
    expect(scroll.scrollTop).toBe(480);
  }
  // another page opens at its top
  {
    const { r, scroll } = await reader();
    r.show(page('runbook', '<p>Berth four lights turn on at dusk.</p>'));
    scroll.scrollTop = 480;
    r.show(page('handbook', '<p>Every crane is checked on Monday.</p>'));
    expect(scroll.scrollTop).toBe(0);
  }
});


test('a glossary word links once, by its exact letters, and never in a heading, code, or a link; what links here stands under the page', async () => {
  const { Linked } = await import('./linked.ts');
  const { r } = await reader();
  r.show(page('runbook', '<h2>CP at night</h2><p>Set <code>CP</code> or <a href="#x">CP</a>, then cp. The CP rate and Cost Plus are one, and CP again.</p>'));
  const area = document.body.lastElementChild!;
  const at = { url: 'https://hub.example.com/w/shop/words#words/cost-plus', title: 'Cost Plus: cost and a markup.' };
  const asked: string[] = [];
  const linked = new Linked({ linked: async (view) => (asked.push(view), { from: { in: [{ kind: 'page', title: 'Guide', part: 'Handbook', space: 'Shop', url: 'https://hub.example.com/w/shop/guide#guide' }], more: 2 }, words: { CP: at, 'Cost Plus': at }, terms: {} }) }, () => true);
  await linked.show(area);
  await linked.show(area);
  expect(asked).toEqual(['runbook']);
  const marks = [...area.querySelectorAll<HTMLAnchorElement>('a.v-term')];
  expect(marks.map((a) => [a.textContent, a.href, a.previousSibling?.textContent])).toEqual([['CP', at.url, ', then cp. The ']]);
  expect(area.querySelector('.v-linked')!.textContent).toBe('Linked fromGuideHandbook, ShopAnd 2 more');
});
