/** What a page tells Sprout and what Sprout can show on it (VAN-5042 points 7 and 10). */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import type { View, ViewOf } from '../../../hub/src/web/views.ts';
import { composerDrafts } from '../chat/composer/draft-store.ts';
import { VIEW_KINDS } from '../views/index.tsx';
import { DockStore } from './dock-store.ts';
import { SproutDock } from './dock.tsx';
import { asksSprout } from './palette.tsx';
import { findPassage, MARK_HIGHLIGHT, pageRefOf, runAct } from './page-acts.ts';
import { DECLARATIONS, declare, type PageDecl } from './page-sprout.ts';
import { SproutStart } from './sprout-start.tsx';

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

  test('the Inbox, a diagram, a document page, a record, an item, and the work list each name their thing by its address', () => {
    const row = (id: string, key: string, title: string) => ({ id, key, title });
    const desk = declare(as('desk', { desk: { rows: [row('item:HAR-12', 'HAR-12', 'Approve the dock lights'), row('item:HAR-14', 'HAR-14', 'Answer the berth question')] }, open: 'item:HAR-14' }), 'Desk');
    expect(desk.things.slice(0, 2)).toEqual([{ kind: 'desk', title: 'Inbox' }, { kind: 'open card', title: 'Answer the berth question', address: 'HAR-14' }]);
    expect(declare(as('doc', { file: 'harbor/berths' }), 'Berths').things).toEqual([{ kind: 'diagram', title: 'Berths', address: 'harbor/berths' }]);
    expect(declare(as('text', { ref: 'harbor/berths/pages/runbook.md', title: 'Runbook' }), 'Runbook').things[0]?.address).toBe('harbor/berths/pages/runbook.md');
    expect(declare(as('record', { ref: 'HAR-2001', title: 'Berths open at dawn' }), 'x').things[0]).toEqual({ kind: 'record', title: 'Berths open at dawn', address: 'HAR-2001' });
    expect(declare(as('item', { item: { key: 'HAR-12', title: 'Fix the dock lights' } }), 'x').things[0]).toEqual({ kind: 'item', title: 'Fix the dock lights', address: 'HAR-12' });
    const work = declare(as('work', { head: { slug: 'harbor' }, work: { head: { title: 'Harbor work' }, filter: { menus: [{ label: 'State', items: [{ label: 'Doing', href: '/w/harbor/work?state=doing', checked: false }] }], clear: '/w/harbor/work' }, views: { built: [{ text: 'Moving now', href: '/w/harbor/work?query=class%3A+in-progress', on: false }], saved: [] } } }), 'Harbor work');
    expect(work.acts).toContain('filter');
    expect(work.filters).toEqual({ 'State: Doing': '/w/harbor/work?state=doing', 'View: Moving now': '/w/harbor/work?query=class%3A+in-progress', 'Clear filters': '/w/harbor/work' });
  });

  test('the Goals place names the cut and year it shows, the goals the reader may open, and its switch as filters', () => {
    const goal = (key: string, title: string, closed = false) => ({ key, title, ...(closed ? { closed } : {}) });
    const view = { year: 2027, words: '2 goals for 2027, in Checkout Team', cuts: [{ id: 'mine', text: 'Mine', href: '/goals', on: false }, { id: 'checkout', text: 'Checkout Team', href: '/goals?cut=checkout', on: true }], years: [{ year: 2026, href: '/goals?cut=checkout&year=2026', on: false }], views: { built: [{ text: 'Open', href: '/goals?cut=checkout&query=state%3A+open', on: false }], saved: [] }, filter: {}, list: { source: { rows: [goal('PAY-1', 'Cut cloud spend', true), goal('TEAM-1', 'Lead the migration')] } } };
    const d = declare(as('goals-place', view), 'Goals');
    expect(d.things).toEqual([{ kind: 'goals', title: '2 goals for 2027, in Checkout Team', address: 'goals/checkout#2027' }, { kind: 'goal', title: 'Lead the migration', address: 'TEAM-1' }]);
    expect(d.filters).toEqual({ 'Whose goals: Mine': '/goals', 'Whose goals: Checkout Team': '/goals?cut=checkout', 'Year: 2026': '/goals?cut=checkout&year=2026', 'View: Open': '/goals?cut=checkout&query=state%3A+open' });
  });

  test('the chat holds no code that names a page', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk(join(import.meta.dir, '../chat'));
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) expect(readFileSync(f, 'utf8')).not.toMatch(/web\/views\.ts|frame\/page-sprout|\.\.\/views\//);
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

  test('mark lights the passage by its words, across the elements it spans', () => {
    const root = drawPage();
    const range = findPassage(root, 'lights on berth four turn');
    expect(range?.toString()).toBe('lights on berth four turn');
    const set: [string, unknown][] = [];
    const real = { css: Object.getOwnPropertyDescriptor(globalThis, 'CSS'), highlight: Object.getOwnPropertyDescriptor(globalThis, 'Highlight') };
    Object.defineProperty(globalThis, 'CSS', { configurable: true, writable: true, value: { highlights: { set: (n: string, h: unknown) => set.push([n, h]), delete: () => undefined } } });
    Object.defineProperty(globalThis, 'Highlight', { configurable: true, writable: true, value: class {} });
    try {
      expect(runAct({ act: 'mark', target: 'berth four' }, ITEM, () => undefined, root)).toBe(true);
      expect(set.map(([n]) => n)).toEqual([MARK_HIGHLIGHT]);
      expect(runAct({ act: 'mark', target: 'words not on the page' }, ITEM, () => undefined, root)).toBe(false);
    } finally {
      for (const [name, d] of [['CSS', real.css], ['Highlight', real.highlight]] as const) {
        if (d) Object.defineProperty(globalThis, name, d);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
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

describe('a thing handed over is a chip in the open conversation', () => {
  test("Ask on a card puts its mention in the dock's draft and opens the dock; no conversation is made", async () => {
    const s = store();
    const sent = wire((url) => (url.includes('/models') ? { models: [], default: '', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : { configured: true, conversations: [] }));
    const v = drawIn(
      <>
        <SproutStart about={{ item: 'HAR-12' }} label="Ask Sprout" says="Puts this card in Sprout's open conversation." from={s} />
        <SproutDock configured page={undefined} from={s} />
      </>,
    );
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Ask Sprout' })));
    expect(s.get().open).toBe(true);
    expect(composerDrafts.read('').prompt).toBe('@HAR-12 ');
    // Another hand-over joins the same draft.
    await act(async () => void s.handOver('About this update: "Shipped: HAR-9 released"'));
    expect(composerDrafts.read('').prompt).toBe('@HAR-12 About this update: "Shipped: HAR-9 released" ');
    expect(sent.filter((c) => c.method === 'POST')).toEqual([]);
  });

  test('the palette offers a sentence to Sprout, never a single word', () => {
    expect(asksSprout('what waits on me today')).toBe(true);
    expect(asksSprout('berths')).toBe(false);
  });
});
