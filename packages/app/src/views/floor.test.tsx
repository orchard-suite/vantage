import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { ActsContext } from '../lib/acts.tsx';
import { drawIn } from '../testing/frame.tsx';
import { RUN } from '../testing/floor-runs.ts';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AgentView } from './agent.tsx';
import { AgentsView, FloorView } from './floor.tsx';

withDom();
withWire();

const FLOOR: ViewOf<'floor'> = {
  kind: 'floor',
  head: [{ text: '1 agent at work.' }, { text: ' ' }, { text: '1 run', href: '#stopped' }, { text: ' stopped before it finished, and ' }, { text: '3 ran today', href: '#day' }, { text: '.' }],
  reader: 'u1',
  owners: [
    { label: 'Anyone', href: '/floor', pressed: true },
    { label: 'You', href: '/floor?owner=me', pressed: false },
  ],
  programs: [],
  working: [RUN],
  day: {
    ticks: [
      { at: 0, label: '8 AM' },
      { at: 0.5, label: '10 AM' },
    ],
    rows: [
      { id: 'run-a', href: '/runs/run-a', key: 'SW-1', title: 'Cache the prices', state: 'working', from: 0.2, to: 1, words: 'beacon on SW-1, 8:30 AM to now, working now' },
      { id: 'run-c', href: '/runs/run-c', key: 'SW-3', title: 'Warm the cache', state: 'stopped', from: 0.1, to: 0.3, tail: 0.4, words: 'beacon on SW-3, 8:15 AM to 9:00 AM, stopped at 9:20 AM' },
    ],
  },
  stopped: [{ id: 'run-c', agent: 'beacon · studio-mac', key: 'SW-3', itemHref: '/w/shop/work/SW-3', title: 'Warm the cache', heard: '9:00 AM', last: 'added a note: the cache warms on deploy', restart: { method: 'PUT', url: '/api/v1/items', body: { item: 'SW-3', delegate: true }, title: 'The next agent run takes it up where this one stopped' }, notes: '/runs/run-c' }],
  stoppedMore: 0,
  delivered: [
    { id: 'j-2', kind: 'job', who: 'goals', state: 'finished', at: '2026-12-01T15:00:00Z', text: 'made 2 things', href: '/runs/j-2', when: '9:00 AM' },
    { id: 'j-1', kind: 'job', who: 'budget', state: 'failed', at: '2026-11-30T15:00:00Z', text: 'failed', href: '/runs/j-1', when: 'yesterday, 9:00 AM' },
  ],
  filtered: false,
};

describe('Agents', () => {
  test('one sentence leads, each run at work is its card, and the day is a lane per run with a stopped run tailing off', () => {
    const c = drawIn(<FloorView view={FLOOR} />).container;
    expect(c.querySelector('h1.fl-line')?.textContent).toBe('1 agent at work. 1 run stopped before it finished, and 3 ran today.');
    expect([...c.querySelectorAll('h1.fl-line a')].map((a) => a.getAttribute('href'))).toEqual(['#stopped', '#day']);
    expect(c.querySelectorAll('.fl-sec .fcard')).toHaveLength(1);
    expect([...c.querySelectorAll('.fcard button')].map((b) => b.textContent)).toEqual(['Steer', 'Stop']);
    expect([...c.querySelectorAll('.fl-lane .fl-bar')].map((b) => [b.className, (b as HTMLElement).style.left, (b as HTMLElement).style.width])).toEqual([
      ['fl-bar working', '20.00%', '80.00%'],
      ['fl-bar stopped', '10.00%', '20.00%'],
    ]);
    const tail = c.querySelector('.fl-lane .fl-tail') as HTMLElement;
    expect([tail.style.left, tail.style.width]).toEqual(['30.00%', '10.00%']);
    expect(c.querySelector('[aria-label="Whose agents"] [aria-current=page]')?.textContent).toBe('Anyone');
    expect(c.querySelector('[aria-label=Program]')).toBeNull();
    expect(c.querySelector('.fl-empty')).toBeNull();
  });

  test('a stopped run shows its last act, restarts where it stopped, and reads its notes; delivered jobs list newest first', async () => {
    const sent = wire();
    let refreshed = 0;
    const c = drawIn(
      <ActsContext.Provider value={{ act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ }}>
        <FloorView view={FLOOR} />
      </ActsContext.Provider>,
    ).container;
    expect(c.querySelector('.fl-st-l')?.textContent).toBe('Last: added a note: the cache warms on deploy');
    expect(c.querySelector('.fl-st-a a')?.getAttribute('href')).toBe('/runs/run-c');
    fireEvent.click([...c.querySelectorAll('.fl-st-a button')].find((b) => b.textContent === 'Restart where it stopped')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/items', method: 'PUT', body: { item: 'SW-3', delegate: true } });
    expect(refreshed).toBe(1);
    expect([...c.querySelectorAll('.fl-dl')].map((d) => [d.querySelector('b')?.textContent, d.querySelector('.fl-when')?.textContent])).toEqual([
      ['goals', '9:00 AM'],
      ['budget', 'yesterday, 9:00 AM'],
    ]);
    expect(c.querySelector('.fl-dl .bad')?.textContent).toBe('failed');
  });

  test('says when no agent is at work here', () => {
    const c = drawIn(<FloorView view={{ ...FLOOR, working: [], day: null, stopped: [], delivered: [], filtered: true }} />).container;
    expect(c.querySelector('.fl-empty b')?.textContent).toBe('No agent is at work here right now.');
  });
});

describe('the agents', () => {
  test('the list draws each agent, how it stands, and what it holds; an empty one says why', () => {
    const view: ViewOf<'agents'> = { kind: 'agents', sentence: '1 agent', owners: [], statuses: [{ label: 'All', href: '/agents', pressed: true }], rows: [{ id: 'agt_1', name: 'beacon', client: 'claude-code', person: 'Ada Example', host: 'studio-mac', status: 'working', statusText: 'working, 1 run', holds: ['BCN-1'], month: '$1.12' }], empty: null };
    const c = drawIn(<AgentsView view={view} />).container;
    expect(c.querySelector('.ag-st')?.textContent).toBe('working, 1 run');
    expect(c.querySelector('[data-label=Holds] .key')?.textContent).toBe('BCN-1');
    expect(drawIn(<AgentsView view={{ ...view, rows: [], empty: 'No agent matches these filters.' }} />).container.querySelector('.fl-empty')?.textContent).toBe('No agent matches these filters.');
  });

  test("an agent's page: its cards, runs, spend, delegations, and Stop all", async () => {
    const view: ViewOf<'agent'> = {
      kind: 'agent',
      id: 'agt_1',
      name: 'beacon',
      status: 'working',
      sub: ['Acts for Ada Example.'],
      reader: 'u1',
      working: [RUN],
      stopAll: ['run-a', 'run-c'],
      handed: [{ key: 'BCN-4', title: 'Next' }],
      runs: [RUN],
      week: { bars: [{ day: 'M', amount: '$1.12', height: 64 }], label: '$1.12 spent this week', note: '$1.12 this week.' },
      delegations: [{ number: 1, over: { kind: 'scope', id: 'shop', name: 'Shop' }, grantedBy: 'Ada Example', grantedOn: 'Dec 1', ends: '2027-06-30', state: 'in force', alone: ['file an item'], ask: [], never: ['close an item'], edit: '/agents/agt_1/delegations/1' }],
      active: 1,
      give: '/agents/agt_1/delegations/new',
      identity: { client: 'claude-code', person: 'Ada Example', host: 'studio-mac', since: 'Dec 1', lastCalled: 'never' },
    };
    let refreshed = 0;
    const sent = wire(() => ({}));
    const c = drawIn(
      <ActsContext.Provider value={{ act: () => undefined, say: () => undefined, refresh: async () => void refreshed++ }}>
        <AgentView view={view} />
      </ActsContext.Provider>,
    ).container;
    expect(c.querySelector('#ag-holds span')?.textContent).toBe('2 items');
    expect(c.querySelectorAll('.ag-run')).toHaveLength(1);
    expect(c.querySelector('.ag-bars')?.getAttribute('aria-label')).toBe('$1.12 spent this week');
    expect([...c.querySelectorAll('.ag-dg h4')].map((h) => h.textContent)).toEqual(['Without asking', 'Never']);
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Stop all runs')!);
    await settle();
    expect(sent.map((s) => s.url)).toEqual(['/api/v1/runs/run-a/stop', '/api/v1/runs/run-c/stop']);
    expect(refreshed).toBe(1);
  });
});
