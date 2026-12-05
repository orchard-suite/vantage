import { afterEach, describe, expect, test } from 'bun:test';
import { pageFailed, pageRefused, pageShown } from './telemetry.ts';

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

  test('a refused page reports its status, and a page that throws reports the error with its kind', () => {
    const calls = listen();
    pageRefused(503);
    pageFailed(new Error('boom'), 'floor');
    expect(calls).toEqual([
      ['event', 'route.error', { status: '503' }],
      ['error', 'boom', { context: { view: 'floor' } }],
    ]);
  });

  test('with no telemetry script, nothing is sent and nothing throws', () => {
    expect(() => {
      pageShown('desk', false, 1);
      pageRefused(500);
      pageFailed(new Error('x'), 'desk');
    }).not.toThrow();
  });
});
