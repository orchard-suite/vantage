import { afterEach, describe, expect, test } from 'bun:test';
import { withDom } from './test-dom.ts';
import type { BundleHub, BundleView } from './bundle.ts';

withDom();

const view = (o: Partial<BundleView>): BundleView => ({ id: 'goals', title: 'Our goals', kind: 'goals', metrics: { score: 0, notes: [] }, ...o }) as BundleView;
const HUB = { documentId: 'd1', version: 'v1', canEdit: false, apiBase: '/api/v1' } as BundleHub;
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

describe('a view the hub fills', () => {
  test('a goals view reads its tree for the width of the pane and the theme worn, and a goal in it is a link', async () => {
    const { LiveViewPane } = await import('./live-view-pane.ts');
    const asked: string[] = [];
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      return new Response('<svg width="300"><a href="/w/checkout-team/work/TEAM-1"><text>Lead the migration</text></a></svg>');
    }) as typeof fetch;
    const root = document.createElement('div');
    const pane = new LiveViewPane(root, HUB);
    root.appendChild(pane.el);
    document.body.appendChild(root);
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 640 });
    pane.show(view({ goals: { cut: 'checkout', year: 2027 } }));
    await new Promise((r) => setTimeout(r, 0));
    expect([root.classList.contains('v-roadmap'), pane.el.hidden]).toEqual([true, false]);
    expect(asked).toEqual(['/api/v1/goals/picture?cut=checkout&year=2027&width=640&theme=light&ground=none']);
    expect(pane.el.querySelector('.v-goals-head a')?.getAttribute('href')).toBe('/goals?cut=checkout&year=2027');
    expect(pane.el.querySelector('.v-goals-tree a')?.getAttribute('href')).toBe('/w/checkout-team/work/TEAM-1');
    // A view the canvas draws gives the area back.
    pane.show(view({ id: 'context', kind: 'relation' }));
    expect([root.classList.contains('v-roadmap'), pane.el.hidden]).toEqual([false, true]);
    root.remove();
  });

  test('a reader not signed in to the hub is told why the goals do not draw', async () => {
    const { LiveViewPane } = await import('./live-view-pane.ts');
    const pane = new LiveViewPane(document.createElement('div'), undefined);
    pane.show(view({ goals: {} }));
    expect(pane.el.textContent).toBe('A goal tree draws its goals for a reader signed in to the hub.');
  });
});
