import { afterEach, describe, expect, test } from 'bun:test';
import { formatRoute, go, parseRoute } from './router.ts';

describe('router', () => {
  test('parses view, node, and open container', () => {
    expect(parseRoute('#subscriptions')).toEqual({ view: 'subscriptions' });
    expect(parseRoute('#subscriptions/prod-sub')).toEqual({ view: 'subscriptions', node: 'prod-sub' });
    expect(parseRoute('#subscriptions/prod-sub?open=rg-prod-web')).toEqual({ view: 'subscriptions', node: 'prod-sub', open: 'rg-prod-web' });
    expect(parseRoute('#subscriptions?open=rg-prod-web')).toEqual({ view: 'subscriptions', open: 'rg-prod-web' });
    expect(parseRoute('')).toEqual({});
  });

  test('round trips encoded ids', () => {
    const r = { view: 'a view', node: 'x/y', open: 'c&d' };
    expect(parseRoute(formatRoute(r))).toEqual(r);
    expect(formatRoute({})).toBe('#');
    expect(formatRoute({ view: 'v' })).toBe('#v');
  });

  describe('go', () => {
    const saved = { location: globalThis.location, history: globalThis.history, dispatchEvent: globalThis.dispatchEvent, HashChangeEvent: globalThis.HashChangeEvent };
    afterEach(() => Object.assign(globalThis, saved));

    /** A page at `/w/ws/doc#start` whose history counts entries and whose window records the events it hears. */
    function page(): { entries: string[]; heard: string[] } {
      const entries = ['/w/ws/doc#start'];
      const heard: string[] = [];
      const loc = { get href(): string { return `https://hub.example${entries.at(-1)!}`; } };
      const hist = {
        state: null,
        replaceState: (_s: unknown, _t: string, url: string) => entries.splice(-1, 1, entries.at(-1)!.replace(/#.*$/, '') + url),
        pushState: (_s: unknown, _t: string, url: string) => entries.push(entries.at(-1)!.replace(/#.*$/, '') + url),
      };
      class FakeHashChange { constructor(readonly type: string, readonly init: { newURL: string }) {} }
      Object.assign(globalThis, { location: loc, history: hist, HashChangeEvent: FakeHashChange, dispatchEvent: (e: FakeHashChange) => (heard.push(`${e.type} ${e.init.newURL}`), true) });
      return { entries, heard };
    }

    test('moves in place: Back leaves the document in one press', () => {
      const { entries, heard } = page();
      go({ view: 'context' });
      go({ view: 'context', node: 'orders-api' });
      go({ view: 'deploy' });
      expect(entries).toEqual(['/w/ws/doc#deploy']);
      expect(heard).toEqual(['hashchange https://hub.example/w/ws/doc#context', 'hashchange https://hub.example/w/ws/doc#context/orders-api', 'hashchange https://hub.example/w/ws/doc#deploy']);
    });

    test('a move to where the reader already is fires nothing', () => {
      const { heard } = page();
      go({ view: 'start' });
      expect(heard).toEqual([]);
    });
  });
});
