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

