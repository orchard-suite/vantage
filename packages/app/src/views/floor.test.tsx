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
  sentence: '1 agent at work on 1 run. $1.12 spent.',
  reader: 'u1',
  owners: [
    { label: 'Anyone', href: '/floor', pressed: true },
    { label: 'You', href: '/floor?owner=me', pressed: false },
  ],
  programs: [],
  working: [{ id: 'agt_1', name: 'beacon · studio-mac', live: true, line: 'For Ada Example on studio-mac, $1.12 spent.', runs: [RUN] }],
  workingAgents: 1,
  stopped: [],
  finished: [{ ...RUN, id: 'run-b', state: 'finished', claimed: false, summary: 'Reads go through the cache.' }],
  finishedSpend: '$1.12',
  filtered: false,
};

describe('the Floor', () => {
  test('draws each agent at work over its cards, the filters as links, and the finished runs folded', () => {
    const c = drawIn(<FloorView view={FLOOR} />).container;
    expect(c.querySelector('.fl-agh')?.getAttribute('href')).toBe('/agents/agt_1');
    expect(c.querySelector('#fl-work span')?.textContent).toBe('1 agent, 1 run');
    expect(c.querySelectorAll('.fl-agent .fcard')).toHaveLength(1);
    expect(c.querySelector('[aria-label="Whose agents"] [aria-current=page]')?.textContent).toBe('Anyone');
    expect(c.querySelector('[aria-label=Program]')).toBeNull();
    expect(c.querySelector('.fl-done .fl-ft small')?.textContent).toBe('Reads go through the cache.');
    expect(c.querySelector('.fl-empty')).toBeNull();
  });

  test('says when no agent is at work here', () => {
    const c = drawIn(<FloorView view={{ ...FLOOR, working: [], workingAgents: 0, finished: [], filtered: true }} />).container;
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
