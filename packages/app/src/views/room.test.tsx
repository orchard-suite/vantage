import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Row } from '../../../hub/src/tracking/read.ts';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { RoomView } from './room.tsx';
import { SpaceEmptyView } from './space-empty.tsx';

withDom();

const AT = '2026-11-27T08:00:00.000Z';

const item = (key: string, o: Partial<Row> = {}): Row => ({ key, title: `Title of ${key}`, state: 'To do', class: 'not-started', kind: 'harbor/work', kindName: 'Work', workspace: 'harbor', holders: [], labels: {}, updated: AT, ...o });

const head = (o: Partial<SpaceHead> = {}): SpaceHead => ({ slug: 'harbor', name: 'Harbor', kind: 'team', author: true, visiting: false, where: 'Space in Platform', pills: [{ word: 'Internal', title: 'Who can see it: everyone in the org' }], copies: [], scopes: [], ...o });

const run: FloorRun = { id: 'run-9', name: 'run nine', agent: { id: 'a2', name: 'vantage', host: 'laptop-2', client: 'claude-code' }, person: { id: 'u-2', name: 'bob@example.com' }, state: 'working', live: true, item: { key: 'SHOP-4', title: 'Warm the cache', workspace: 'shop', state: 'doing', class: 'in-progress' }, claimed: true, items: 1, last: { what: 'claimed it', key: 'SHOP-4', workspace: 'shop', at: AT }, started: AT, heard: AT, ended: null, stop: null, spend: { amount: 1.5, currency: 'USD' }, asks: null, summary: null, resumed: false };

function room(o: Partial<ViewOf<'room'>> = {}): ViewOf<'room'> {
  const held = ['HBR-1', 'HBR-2', 'HBR-3', 'HBR-4', 'HBR-5'].map((k) => item(k, { class: 'in-progress', holders: ['user@example.com'], labels: { size: 'S' } }));
  return {
    kind: 'room',
    head: head(),
    room: {
      counts: { 'not-started': 2, 'in-progress': 5 },
      total: 7,
      members: [
        { kind: 'person', who: 'user@example.com', held },
        { kind: 'agent', who: 'vantage on laptop-1', for: 'user@example.com', live: true, held: [item('HBR-6', { run: 'run-1', beats: true })] },
      ],
      heldTotal: 6,
      next: [item('HBR-7')],
      nextTotal: 2,
      decided: [{ ref: 'HAR-3001', title: 'Releases are signed', status: 'accepted', on: '2026-11-20', href: '/w/harbor/decisions/HAR-3001' }],
      decidedTotal: 1,
      proposed: 2,
      away: [{ agent: 'vantage on laptop-2', for: 'bob@example.com', run }],
    },
    docs: [{ slug: 'harbor-map', name: 'Harbor map', form: 'diagram' }],
    docsTotal: 1,
    hasWork: true,
    me: ['user@example.com'],
    spaceNames: { shop: 'Shop' },
    ...o,
  };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

describe('the Room', () => {
  test('heads the space with where it sits, who is at work, and its pills, and switches to the boards', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    expect(container.querySelector('h1')?.textContent).toBe('Harbor');
    const sub = container.querySelector('.psub')?.textContent ?? '';
    expect(sub).toContain('Space in Platform');
    expect(sub).toContain('1 person, 1 agent at work');
    expect(container.querySelector('.pill')?.getAttribute('title')).toBe('Who can see it: everyone in the org');
    expect(container.querySelector('.room-views a[href="/w/harbor?tab=work"]')).toBeTruthy();
  });

  test('draws the work by class as one bar that adds up', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    expect(container.querySelector('.room-strip')?.getAttribute('aria-label')).toBe('7 items: 2 not started, 5 in progress');
    expect([...container.querySelectorAll('.room-legend > span')].map((s) => s.textContent)).toEqual(['2 not started', '5 in progress']);
  });

  test('lists who holds what, the reader first as You, four cards each, and the rest on the board', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    const rows = [...container.querySelectorAll('.room-grid .room-row')];
    expect(rows[0]!.querySelector('.room-you')?.textContent).toBe('You');
    expect(rows[0]!.querySelectorAll('.room-card')).toHaveLength(4);
    expect(rows[0]!.querySelector('.room-more')?.textContent).toBe('1 more on the board');
    expect(rows[1]!.textContent).toContain('Agent for A User. Working on 1 item.');
    expect(rows[1]!.querySelector('.room-line')?.textContent).toBe('Working now');
  });

  test('an agent that holds nothing here says where it works now, with its run', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    const away = container.querySelector('.room-away')!;
    expect(away.textContent).toContain('Holds nothing here. Working SHOP-4 in Shop: claimed it');
    expect(away.textContent).toContain('$1.50');
    expect(away.querySelector('a[href="/runs/run-9"]')?.textContent).toBe("See the agent's work");
  });

  test('its lanes: up next with a link to all, decided lately with what waits, and the docs', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    const lane = (id: string) => container.querySelector(`#${id}`)!.closest('section')!;
    expect(lane('room-next').querySelector('.room-all')?.textContent).toBe('All 2');
    expect(lane('room-dec').querySelector('.room-all')?.textContent).toBe('2 records proposed');
    expect(lane('room-dec').querySelector('time')?.getAttribute('datetime')).toBe('2026-11-20');
    expect(lane('room-docs').querySelector('a[href="/w/harbor/harbor-map"]')?.textContent).toBe('Harbor map');
    expect(lane('room-docs').querySelector('.room-m')?.textContent).toBe('Diagram');
  });

  test('a space with no work has no boards, no holders, and no up next', () => {
    const { container } = drawIn(<RoomView view={room({ hasWork: false })} />);
    expect(container.querySelector('.room-views')).toBeNull();
    expect(container.querySelector('#room-h')).toBeNull();
    expect(container.querySelector('#room-next')).toBeNull();
    expect(container.querySelector('#room-dec')).toBeTruthy();
  });

  test('a visiting admin is told, a copy shows its lock and source, and the scopes close the page', () => {
    const h = head({ visiting: true, lock: { kind: 'mirror', tracker: 'Jira', project: 'SHOP', sister: { slug: 'shop', name: 'Shop' } }, mirror: { tracker: 'Jira', project: 'SHOP', live: true }, scopes: [{ axis: 'owner', name: 'Checkout', above: ['Payments'], fields: [{ title: 'Mission', value: 'Every tool works.', from: 'Acme' }] }] });
    const { container } = drawIn(<RoomView view={room({ head: h })} />);
    expect(container.querySelector('.banner')?.textContent).toContain('You see this workspace as an org admin.');
    expect(container.querySelector('.ws-lock')?.textContent).toBe('Copied from Jira project SHOP. Edit it there until you switch over. New work goes in Shop.');
    expect(container.querySelector('.ws-meta')?.textContent).toContain('Copied from Jira SHOP');
    expect(container.querySelector('.ws-scope p')?.textContent).toBe('Part of Checkout, in Payments');
    expect(container.querySelector('.ws-scope dd')?.textContent).toBe('Every tool works.Inherited from Acme');
  });

  test("the year's goals show as cards with their weight and an overall bar", () => {
    const goal = { progress: 0.5, attributed: 0.5, attested: 0 } as ViewOf<'room'>['goals'] extends infer G ? (G extends { goals: readonly (infer R)[] } ? R extends { goal: infer V } ? V : never : never) : never;
    const goals = { workspace: 'harbor', year: 2026, kinds: [{ address: 'harbor/goals', name: 'Harbor goals' }], goals: [{ key: 'HGL-1', title: 'Ship faster', state: 'Open', class: 'in-progress' as const, weight: 60, goal, children: [] }], total: 1, years: [2026, 2027] };
    const { container } = drawIn(<RoomView view={room({ goals })} />);
    expect(container.querySelector('#room-goals')?.textContent).toContain('Goals for 2026');
    expect(container.querySelector('.room-next-year')?.getAttribute('href')).toBe('/w/harbor/goals?year=2027');
    expect(container.querySelector('.room-gcards .room-size')?.textContent).toBe('60%');
    expect(container.querySelector('.room-gsum .gl-bar')?.getAttribute('aria-label')).toBe('Goals for 2026: 50%, 50% attributed, 0% attested');
  });
});

describe('an empty space', () => {
  test('offers each thing it can hold, and makes a decision list in place', async () => {
    const sent: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    let refreshed = 0;
    const asked: string[] = [];
    const acts: Acts = { act: (a) => void asked.push(a), say: () => undefined, refresh: async () => void refreshed++ };
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={acts}>
        <SpaceEmptyView view={{ kind: 'space-empty', head: head(), members: [{ kind: 'user', name: 'user@example.com', role: 'author' }, { kind: 'team', name: 'Harbor crew', role: 'viewer' }] }} />
      </ActsContext.Provider>,
    );
    expect([...container.querySelectorAll('.st-form b')].map((b) => b.textContent)).toEqual(['Records', 'Docs', 'Work', 'Connectors']);
    expect(container.querySelector('.psub')?.textContent).toContain('It holds nothing yet.');
    expect([...container.querySelectorAll('.st-tr .pill')].map((p) => p.textContent)).toEqual(['Can edit', 'Can view']);
    fireEvent.click(getByText('New project'));
    expect(asked).toEqual(['create:project:harbor']);
    (container.querySelector('#reg-prefix') as HTMLInputElement).value = 'har';
    (container.querySelector('#reg-name') as HTMLInputElement).value = 'Harbor decisions';
    fireEvent.submit(container.querySelector('form.st-ctl')!);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/workspaces/harbor/registries', body: { prefix: 'HAR', name: 'Harbor decisions' } }]);
    expect(refreshed).toBe(1);
  });

  test('a restricted area holds only documents, and a reader who may not edit gets no buttons', () => {
    const { container } = drawIn(<SpaceEmptyView view={{ kind: 'space-empty', head: head({ kind: 'area', author: false }), members: [] }} />);
    expect([...container.querySelectorAll('.st-form b')].map((b) => b.textContent)).toEqual(['Docs']);
    expect(container.querySelector('.st-form .go a')).toBeNull();
    expect(container.querySelector('.psub')?.textContent).toContain('Only you and your own agents see what is here');
  });
});
