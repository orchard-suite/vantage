import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Row } from '../../../hub/src/tracking/read.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import { drawIn } from '../testing/frame.tsx';
import { dock } from '../frame/dock-store.ts';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { RoomView } from './room.tsx';
import { SpaceEmptyView } from './space-empty.tsx';

withDom();

const AT = '2026-11-27T08:00:00.000Z';

const item = (key: string, o: Partial<Row> = {}): Row => ({ key, title: `Title of ${key}`, state: 'To do', class: 'not-started', kind: 'harbor/work', kindName: 'Work', workspace: 'harbor', holders: [], labels: {}, updated: AT, ...o });

const head = (o: Partial<SpaceHead> = {}): SpaceHead => ({ slug: 'harbor', name: 'Harbor', kind: 'team', author: true, visiting: false, where: 'Space in Platform', pills: [{ word: 'Internal', title: 'Who can see it: everyone in the org' }], copies: [], scopes: [], ...o });

function room(o: Partial<ViewOf<'room'>> = {}): ViewOf<'room'> {
  return {
    kind: 'room',
    head: head(),
    health: { word: 'watch', story: [{ text: '12 items shipped in two weeks. ' }, { text: '3 items', href: '/w/harbor?tab=work' }, { text: ' wait in review.' }], edit: true },
    room: {
      counts: { 'not-started': 2, 'in-progress': 3, done: 12 },
      total: 17,
      shipped: 12,
      review: { n: 3, keys: ['HBR-4', 'HBR-5', 'HBR-6'], ask: 'Review these 3 items with me as a set: HBR-4, HBR-5, HBR-6.' },
      next: [item('HBR-7', { labels: { size: 'S' } }), item('HBR-8')],
      nextTotal: 2,
      ordered: false,
      decided: [{ ref: 'HAR-3001', title: 'Releases are signed', status: 'accepted', on: '2026-11-20', href: '/w/harbor/decisions/HAR-3001' }],
      decidedTotal: 1,
      accepted: 9,
      proposed: 2,
      agents: [
        { id: 'run-1', agent: 'vantage on laptop-1', for: 'user@example.com', state: 'stopped', live: false, item: { key: 'HBR-6', title: 'Warm the cache', workspace: 'harbor' }, at: AT },
        { id: 'run-2', agent: 'vantage on laptop-2', for: 'user@example.com', state: 'finished', live: false, at: AT, summary: 'Shipped the cache.' },
      ],
    },
    docs: [{ slug: 'harbor-map', name: 'Harbor map', form: 'diagram' }],
    docsTotal: 1,
    hasWork: true,
    ...o,
  };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  dock.close();
  dock.takeHanded();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('the Overview', () => {
  test("lists the orders on the space's work under Next, each with whose move it is", () => {
    const orders: NonNullable<ViewOf<'room'>['orders']> = { rows: [{ key: 'ADA-3', title: 'Ship the price cache', href: '/w/ada/work/ADA-3', move: 'run', class: 'in-progress', goals: { done: 0, total: 2 }, line: { text: 'SW-1 (Cache the prices) is next, and it starts on builder.', at: '2026-12-11T15:00:00Z' } }], moves: { run: 1, machine: 0, person: 0 } };
    const { container } = drawIn(<RoomView view={room({ orders })} />);
    const sect = container.querySelector('#ov-orders')!.closest('section')!;
    expect(sect.textContent).toContain('1 an agent works it');
    expect(sect.querySelector('.ord-move')?.textContent).toBe('an agent works it');
    expect(sect.querySelector('.ord-line')?.textContent).toContain('starts on builder');
    expect(drawIn(<RoomView view={room()} />).container.querySelector('#ov-orders')).toBeNull();
  });

  test('heads the space with where it sits and its pills, and switches to the boards', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    expect(container.querySelector('h1')?.textContent).toBe('Harbor');
    expect(container.querySelector('.psub')?.textContent).toContain('Space in Platform');
    expect(container.querySelector('.pill')?.getAttribute('title')).toBe('Who can see it: everyone in the org');
    expect(container.querySelector('.room-views a[href="/w/harbor?tab=work"]')).toBeTruthy();
  });

  test('opens on the health word and the story, its numbers as links, drafted until the owner sets it', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    expect([container.querySelector('.ov-word')?.textContent, container.querySelector('.ov-word')?.getAttribute('data-tone')]).toEqual(['Watch', 'warn']);
    expect(container.querySelector('.ov-story')?.textContent).toBe('12 items shipped in two weeks. 3 items wait in review.');
    expect(container.querySelector('.ov-story a')?.getAttribute('href')).toBe('/w/harbor?tab=work');
    expect(container.querySelector('.ov-by')?.textContent).toBe('Drafted from the facts below. Set the word and story yourself');
    const set = drawIn(<RoomView view={room({ health: { word: 'on track', story: [{ text: 'Calm.' }], set: { by: 'user@example.com', on: '2026-11-20T10:00:00Z', story: true }, edit: false } })} />).container;
    expect(set.querySelector('.ov-by')?.textContent).toContain('Set by A User');
    expect(set.querySelector('.ov-by button')).toBeNull();
  });

  test('the owner sets the word and story in place, and an empty story asks for the draft', async () => {
    const sent: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    let refreshed = 0;
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={{ act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ }}>
        <RoomView view={room()} />
      </ActsContext.Provider>,
    );
    fireEvent.click(getByText('Set the word and story yourself'));
    fireEvent.click(getByText('At risk'));
    fireEvent.change(container.querySelector('#ov-story')!, { target: { value: '  The signer is down.  ' } });
    fireEvent.submit(container.querySelector('.ov-form')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/workspaces/harbor', body: { settings: { status: { word: 'at risk', story: 'The signer is down.' } } } }]);
    expect(refreshed).toBe(1);
    expect(container.querySelector('.ov-form')).toBeNull();
  });

  test('counts the work by where it is, saying how much of what is in progress sits in review', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    expect([...container.querySelectorAll('.ov-shape > div')].map((d) => d.textContent)).toEqual(['2not started', '3in progress, all of them in review', '12done', '0parked']);
  });

  test('lists Next in order, says when nothing is ordered, and hands the cluster and the order to Sprout', () => {
    const { container, getByText } = drawIn(<RoomView view={room()} />);
    expect([...container.querySelectorAll('.ov-next li')].map((l) => l.textContent)).toEqual(['1HBR-7Title of HBR-7S', '2HBR-8Title of HBR-8']);
    expect(container.querySelector('.ov-order span')?.textContent).toBe('None of the 2 has an order yet, so agents pick the oldest first.');
    fireEvent.click(getByText('Review them as a set'));
    fireEvent.click(getByText('Ask Sprout to propose one'));
    const handed = dock.takeHanded();
    expect(handed[0]).toBe('Review these 3 items with me as a set: HBR-4, HBR-5, HBR-6.');
    expect(handed[1]).toContain('Propose an order for the 2 items not started in Harbor');
    const { review: _r, ...calm } = room().room;
    expect(drawIn(<RoomView view={room({ room: { ...calm, ordered: true } })} />).container.querySelector('.ov-order, .ov-stuck')).toBeNull();
  });

  test('closes with Decided this week, the agents since last night, and the docs', () => {
    const { container } = drawIn(<RoomView view={room()} />);
    const sect = (id: string) => container.querySelector(`#${id}`)!.closest('section')!;
    expect(sect('ov-dec').querySelector('.ov-ss')?.textContent).toBe('1 this week, 9 in all, 2 proposed');
    expect(sect('ov-dec').querySelector('time')?.getAttribute('datetime')).toBe('2026-11-20');
    const runs = [...sect('ov-agents').querySelectorAll('.ov-ra')].map((r) => r.textContent);
    expect(runs).toEqual(['vantage on laptop-1, for A User. Stopped before it finished. See where it stopped', "vantage on laptop-2, for A User. Shipped the cache. See the agent's work"]);
    expect(sect('ov-docs').querySelector('a[href="/w/harbor/harbor-map"]')?.textContent).toBe('Harbor map');
  });

  test('a space with no work has no boards, no Next, and no agents', () => {
    const { container } = drawIn(<RoomView view={room({ hasWork: false })} />);
    expect(container.querySelector('.room-views')).toBeNull();
    expect(container.querySelector('#ov-next')).toBeNull();
    expect(container.querySelector('#ov-agents')).toBeNull();
    expect(container.querySelector('#ov-dec')).toBeTruthy();
  });

  test('a visiting admin is told, a copy shows its lock and source, and the scopes close the page', () => {
    const h = head({ visiting: true, lock: { kind: 'mirror', tracker: 'Jira', project: 'SHOP', sister: { slug: 'shop', name: 'Shop' } }, mirror: { tracker: 'Jira', project: 'SHOP', live: true }, scopes: [{ axis: 'owner', name: 'Checkout', above: ['Payments'], fields: [{ title: 'Mission', value: 'Every tool works.', from: 'Acme' }] }] });
    const { container } = drawIn(<RoomView view={room({ head: h })} />);
    expect(container.querySelector('.banner')?.textContent).toContain('You see this team space as a Platform admin.');
    expect(container.querySelector('.ws-lock')?.textContent).toBe('Copied from Jira project SHOP. Edit it there until you switch over. New work goes in Shop.');
    expect(container.querySelector('.ws-meta')?.textContent).toContain('Copied from Jira SHOP');
    expect(container.querySelector('.ws-scope p')?.textContent).toBe('Part of Checkout, in Payments');
  });

  test("the year's goals show each against its own period's pace, behind ones marked (VAN-3159)", () => {
    const goals = { workspace: 'harbor', year: 2026, kinds: [], goals: [], total: 2, years: [2026] };
    const pace = { year: 2026, daysLeft: 21, rows: [{ key: 'HGL-1', title: 'Ship faster', href: '/w/harbor/work/HGL-1', progress: 0.5, pace: 0.94, behind: true }, { key: 'HGL-2', title: 'Hire a pilot', href: '/w/harbor/work/HGL-2', progress: 0.1, behind: false }] };
    const { container } = drawIn(<RoomView view={room({ goals, pace })} />);
    expect(container.querySelector('#ov-goals')?.textContent).toBe('2026 goals');
    expect([...container.querySelectorAll('.td-goals .td-gbar')].map((b) => b.getAttribute('aria-label'))).toEqual(['50% done against 94% of its period', '10% done, no period set']);
    expect(container.querySelectorAll('.td-goals li.behind').length).toBe(1);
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
