/** The Desk is two lists (ORC-4026 point 6): the reader's move, what to start folded at its end, and beside it what they wait on with who holds each. */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeskRow, WaitRow } from '../../../hub/src/desk/queue.ts';
import { NO_WEIGHT } from '../../../hub/src/desk/weight.ts';
import { drawIn } from '../testing/frame.tsx';
import { DeskView } from './desk.tsx';

withDom();

const AGO = (h: number): string => new Date(Date.now() - h * 3_600_000).toISOString();

const wait = (key: string, holder: WaitRow['holder']): WaitRow => ({ id: `wait:${key}`, key, title: `Title of ${key}`, space: 'Shop', holder, href: `/w/shop/work/${key}`, class: 'in-progress' });

const start = (key: string): DeskRow => ({ id: `item:${key}`, lane: 'start', form: 'move', key, keyHref: `/w/shop/work/${key}`, title: `Title of ${key}`, what: 'ready', who: { kind: 'hub' }, where: 'Shop, your turn: start it, or hand it to your agents', at: AGO(30), href: `/w/shop/work/${key}`, weight: NO_WEIGHT });

const desk = (o: Partial<ViewOf<'desk'>> = {}): ViewOf<'desk'> => ({
  kind: 'desk',
  desk: {
    rows: ['SW-1', 'SW-2', 'SW-3', 'SW-4', 'SW-5'].map(start),
    mentioned: [],
    counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, start: 5, check: 0 },
    more: 0,
    waits: {
      rows: [
        wait('SW-8', { kind: 'person', name: 'bob@example.com', since: AGO(50), line: 'bob@example.com, to answer its question' }),
        wait('SW-9', { kind: 'run', name: 'vantage on laptop-1', since: AGO(2), line: 'its holder: vantage on laptop-1' }),
        wait('ORD-1', { kind: 'machine', name: 'your machine', since: AGO(1), line: 'the machine of ada@example.com, which works its goals' }),
      ],
      total: 4,
    },
  },
  tab: 'needs',
  view: 'list',
  upkeep: [],
  ahead: [],
  stage: { empty: true, gone: false },
  told: [],
  floor: { working: [], stopped: [] },
  shipped: [],
  timeline: [],
  delivered: [],
  reader: 'u-1',
  snoozed: [],
  ...o,
});

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('the two lists', () => {
  test("the reader's move ends with what they start, folded past the first few, and never counts on the badge", () => {
    const { container } = drawIn(<DeskView view={desk()} />);
    expect(texts(container, '.ib-tabs a')).toEqual(['Needs you0', 'You wait on4', 'Upkeep0', 'Updates0', 'Snoozed0']);
    const group = container.querySelector('.dq-grp[aria-label="Start"]')!;
    expect(group.querySelector('.dq-gc')?.textContent).toBe('5');
    expect(group.querySelectorAll(':scope > .dq-list > .dq-row')).toHaveLength(3);
    expect(group.querySelector('.dq-fold summary')?.textContent).toBe('2 more yours to start');
    expect(texts(group, '.dq-st')[0]).toBe('Yours to start');
  });

  test('what the reader waits on says who holds each, what they do, and for how long', () => {
    const { container } = drawIn(<DeskView view={desk({ tab: 'waits' })} />);
    const rows = [...container.querySelectorAll('.dq-wait')];
    expect(rows.map((r) => r.getAttribute('data-row'))).toEqual(['wait:SW-8', 'wait:SW-9', 'wait:ORD-1']);
    expect(rows.map((r) => [r.querySelector('.dq-st')?.textContent, r.querySelector('.dq-d')?.textContent])).toEqual([
      ['Person', 'bob@example.com'],
      ['Agent at work', 'vantage on laptop-1'],
      ['Machine', 'your machine'],
    ]);
    expect(rows[0]!.querySelector('time')?.textContent).toBe('2d');
    expect(rows[2]!.querySelector('.dq-q')?.textContent).toBe('the machine of ada@example.com, which works its goals');
    expect(rows[1]!.querySelector('a.dq-open')?.getAttribute('href')).toBe('/w/shop/work/SW-9');
    expect(container.querySelector('.dq-grp[aria-label="You wait on"] .dq-more')?.textContent).toBe('1 more, the newest waits');
    // Nothing here asks for an act, so no card opens beside it.
    expect(container.querySelector('#desk-stage')).toBeNull();
  });

  test('a reader who waits on nobody reads so', () => {
    const empty = desk({ tab: 'waits' });
    const { container } = drawIn(<DeskView view={{ ...empty, desk: { ...empty.desk, waits: { rows: [], total: 0 } } }} />);
    expect(container.querySelector('.dq-none')?.textContent).toBe('You wait on nobody. Everything of yours is yours to move.');
  });
});
