import { afterEach, describe, expect, test } from 'bun:test';
import { pageFailed, pageRefused, pageShown, writeStarted } from './telemetry.ts';

type Call = readonly [string, ...unknown[]];

/** A stand-in for the telemetry script's API that keeps what the app told it. */
function listen(): Call[] {
  const calls: Call[] = [];
  (globalThis as { faro?: unknown }).faro = {
    api: {
      setView: (v: unknown) => calls.push(['view', v]),
      pushEvent: (name: string, attrs?: unknown) => calls.push(['event', name, attrs]),
      pushError: (e: Error, o?: unknown) => calls.push(['error', e.message, o]),
    },
  };
  return calls;
}

afterEach(() => {
  delete (globalThis as { faro?: unknown }).faro;
});

describe("the app's telemetry", () => {
  test('the first page sets the view; a move to another is a route change with its kind and time, never its address', () => {
    const calls = listen();
    pageShown('desk', true, 12);
    pageShown('item', false, 87.6);
    expect(calls).toEqual([
      ['view', { name: 'desk' }],
      ['view', { name: 'item' }],
      ['event', 'route.change', { view: 'item', ms: '88' }],
    ]);
  });

  test("a write's events name its route, never a key, an id, a name, or a query", () => {
    const calls = listen();
    writeStarted('PUT', '/api/v1/items')('landed', 200);
    writeStarted('POST', '/api/v1/admin/teams/platform/members/ada?as=sam')('refused', 403);
    writeStarted('POST', 'https://hub.example/api/v1/items/SHOP-12/move')('failed');
    const said = calls.map((c) => [c[1], (c[2] as Record<string, string>).route, (c[2] as Record<string, string>).outcome, (c[2] as Record<string, string>).status]);
    expect(said).toEqual([
      ['write.start', '/api/v1/items', undefined, undefined],
      ['write.end', '/api/v1/items', 'landed', '200'],
      ['write.start', '/api/v1/admin/:x/:x/:x/:x', undefined, undefined],
      ['write.end', '/api/v1/admin/:x/:x/:x/:x', 'refused', '403'],
      ['write.start', '/api/v1/items/:x/:x', undefined, undefined],
      ['write.end', '/api/v1/items/:x/:x', 'failed', undefined],
    ]);
  });

  test('with no telemetry script, nothing is sent and nothing throws', () => {
    expect(() => {
      pageShown('desk', false, 1);
      pageRefused(500);
      pageFailed(new Error('x'), 'desk');
      writeStarted('PUT', '/api/v1/items')('landed', 200);
    }).not.toThrow();
  });
});
