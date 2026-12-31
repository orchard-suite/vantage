/** What a page tells Sprout and what Sprout can show on it (VAN-5042 points 7 and 10). */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { wire, withWire } from '../testing/wire.ts';
import type { View, ViewOf } from '../../../hub/src/web/views.ts';
import { composerDrafts } from '../chat/composer/draft-store.ts';
import { VIEW_KINDS } from '../views/index.tsx';
import { DockStore } from './dock-store.ts';
import { pageRefOf, runAct, type PageDecl } from '@orchard-suite/ui/sprout';
import { DECLARATIONS } from './page-sprout.ts';

withDom();
withWire();
afterEach(() => {
  composerDrafts.clear('');
  document.body.innerHTML = '';
});

const store = (): DockStore => new DockStore({ getItem: () => null, setItem: () => undefined } as unknown as Storage);

/** A page as the hub sends it, cut to what its declaration reads. */
const as = <K extends View['kind']>(kind: K, rest: object): View => ({ kind, ...rest }) as unknown as ViewOf<K>;

describe("a page's declaration", () => {
  test('every page the app draws has one; a new page without one fails here and in the build', () => {
    for (const kind of VIEW_KINDS) expect(typeof DECLARATIONS[kind]).toBe('function');
    expect(Object.keys(DECLARATIONS).sort()).toEqual([...VIEW_KINDS].sort());
  });

});

const ITEM: PageDecl = { things: [{ kind: 'item', title: 'Fix the dock lights', address: 'HAR-12' }], acts: ['go', 'mark', 'panel'] };

/** A page body with headings, a passage across two elements, and a panel. */
function drawPage(): HTMLElement {
  document.body.innerHTML = '<main id="main"><h1>Fix the dock lights</h1><h2>Done when</h2><p>The lights on <b>berth four</b> turn on at dusk.</p><details data-sprout-panel="Activity"><summary>Activity</summary>Moved.</details></main>';
  return document.querySelector('main')!;
}

describe("Sprout's acts on the page", () => {
  test('a message carries the things, the words selected, and the acts open as the page is drawn', () => {
    const root = drawPage();
    const ref = pageRefOf('/w/harbor/work/HAR-12', 'Fix the dock lights', ITEM, '  berth   four ', root);
    expect(ref.things).toEqual(ITEM.things);
    expect(ref.selected).toBe('berth four');
    expect(ref.acts?.map((a) => a.act)).toEqual(['go', 'mark', 'panel']);
    expect(ref.acts?.[0]?.targets).toEqual(['Fix the dock lights', 'Done when']);
    expect(ref.acts?.[2]?.targets).toEqual(['Activity']);
  });

  test('panel opens one the page marks, filter opens its address, and an act the page does not offer does nothing', () => {
    const root = drawPage();
    expect(runAct({ act: 'panel', target: 'Activity' }, ITEM, () => undefined, root)).toBe(true);
    expect(root.querySelector('details')?.open).toBe(true);
    const went: string[] = [];
    expect(runAct({ act: 'filter', target: 'State: Doing' }, ITEM, (h) => went.push(h), root)).toBe(false);
    const work: PageDecl = { things: [], acts: ['filter'], filters: { 'State: Doing': '/w/harbor/work?state=doing' } };
    expect(runAct({ act: 'filter', target: 'State: Doing' }, work, (h) => went.push(h), root)).toBe(true);
    expect(went).toEqual(['/w/harbor/work?state=doing']);
    expect(runAct({ act: 'delete', target: 'HAR-12' }, ITEM, () => undefined, root)).toBe(false);
  });
});

