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

const hours = Array.from({ length: 25 }, (_, h) => ({ at: h / 24, label: `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`, work: h >= 8 && h <= 17 }));
const RESTART = { method: 'PUT' as const, url: '/api/v1/items', body: { item: 'SW-3', delegate: true }, title: 'The next agent run takes it up where this one stopped' };
const lane = { href: '', program: 'Shop', agent: 'beacon · studio-mac', person: { id: 'u-ada', name: 'Ada Example' }, claimed: false, resume: false, restart: null, words: '', marks: [] };

const FLOOR: ViewOf<'floor'> = {
  kind: 'floor',
  head: [{ text: '1 working', tone: 'working' }, { text: ', ' }, { text: '1 stopped', tone: 'stopped' }, { text: ', and 3 ran today.' }],
  reader: 'u1',
  owners: [
    { label: 'Anyone', href: '/floor', pressed: true },
    { label: 'You', href: '/floor?owner=me', pressed: false },
  ],
  programs: [],
  groups: [
    { label: 'One list', href: '/floor', pressed: true },
    { label: 'By program', href: '/floor?group=program', pressed: false },
  ],
  group: 'none',
  day: {
    hours,
    work: { from: 8 / 24, to: 17 / 24 },
    now: 0.5,
    rows: [
      { ...lane, id: 'run-a', href: '/runs/run-a', key: 'SW-1', title: 'Cache the prices', state: 'working', status: 'working 2 h', tag: 'working', life: { from: 0.3, to: 0.5 }, spans: [{ key: 'SW-1', from: 0.35, to: 0.5, open: true }], claimed: true },
      { ...lane, id: 'run-c', href: '/runs/run-c', key: 'SW-3', title: 'Warm the cache', state: 'stopped', program: null, status: 'stopped 9:20 AM', tag: 'stopped', life: { from: 0.1, to: 0.4 }, before: 'Dec 1', spans: [{ key: 'SW-3', from: 0.2, to: 0.4, open: false }], restart: RESTART },
      { ...lane, id: 'run-b', href: '/runs/run-b', key: 'SW-2', title: 'Read through the cache', state: 'finished', status: 'finished 9:00 AM', tag: 'done', life: { from: 0.32, to: 0.38 }, spans: [] },
    ],
    jobs: [],
  },
  pager: { day: '2026-12-12', today: '2026-12-12', label: 'Today', prev: { href: '/floor?day=2026-12-10', label: 'Thu, Dec 10' }, base: '/floor', active: ['2026-11-30', '2026-12-10', '2026-12-12'] },
  earlier: [{ id: 'run-d', agent: 'beacon · studio-mac', key: 'SW-4', itemHref: '/w/shop/work/SW-4', title: 'Trim the cache', heard: 'Dec 1, 9:00 AM', last: 'added a note: the cache warms on deploy', restart: RESTART, notes: '/runs/run-d' }],
  earlierMore: 0,
  delivered: [
    { id: 'j-2', kind: 'job', who: 'goals', state: 'finished', at: '2026-12-01T15:00:00Z', text: 'made 2 things', href: '/runs/j-2', when: '9:00 AM', count: 3, first: 'Nov 29, 9:00 AM' },
    { id: 'j-1', kind: 'job', who: 'budget', state: 'failed', at: '2026-11-30T15:00:00Z', text: 'failed', href: '/runs/j-1', when: 'yesterday, 9:00 AM', count: 1 },
  ],
  filtered: false,
};

const acts = (sent: () => void = () => undefined) => ({ act: () => undefined, say: () => undefined, refresh: async () => void sent() });

describe('Agents', () => {
  test('one line leads, and the day is a lane per run: its life, a bar per item it held, and its state', () => {
    const c = drawIn(<FloorView view={FLOOR} />).container;
    expect(c.querySelector('h1.fl-line')?.textContent).toBe('1 working, 1 stopped, and 3 ran today.');
    expect([...c.querySelectorAll('h1.fl-line .fl-n')].map((b) => b.className)).toEqual(['fl-n working', 'fl-n stopped']);
    expect([...c.querySelectorAll('.dy-row')].map((r) => [r.getAttribute('data-run'), r.className])).toEqual([
      ['run-a', 'dy-row working'],
      ['run-c', 'dy-row stopped'],
      ['run-b', 'dy-row finished'],
    ]);
    const bar = c.querySelector('[data-run=run-a] .dy-bar') as HTMLElement;
    expect([bar.className, bar.style.left, bar.style.width]).toEqual(['dy-bar working', '35.000%', '15.000%']);
    expect(c.querySelector('[data-run=run-c] .dy-bar')?.className).toBe('dy-bar stopped');
    expect(c.querySelector('[data-run=run-c] .dy-flag')).not.toBeNull();
    expect(c.querySelector('[data-run=run-c] .dy-st')?.textContent).toBe('stopped');
    // Whose agent it is: the person it acts for, by face.
    expect(c.querySelector('[data-run=run-c] .dy-name .face')?.getAttribute('aria-label')).toBe('Ada Example');
    expect(c.querySelector('[data-run=run-c] .dy-t')?.getAttribute('title')).toBe('Warm the cache\nstopped 9:20 AM, open since Dec 1');
    // The hours outside 8 AM to 5 PM are dimmed; the labels skip the closing midnight.
    expect(c.querySelectorAll('.dy-off')).toHaveLength(2);
    expect(c.querySelectorAll('.dy-tick')).toHaveLength(24);
    expect(c.querySelectorAll('.dy-tick.work')).toHaveLength(10);
    expect(c.querySelector('[aria-label=Owner] [aria-checked=true]')?.textContent).toBe('Anyone');
    expect(c.querySelector('[aria-label=Program]')).toBeNull();
    expect(c.querySelector('.dy-grp')).toBeNull();
  });

  test('a run at work is steered and stopped from its lane', async () => {
    const sent = wire(() => ({}));
    let refreshed = 0;
    const c = drawIn(
      <ActsContext.Provider value={acts(() => refreshed++)}>
        <FloorView view={FLOOR} />
      </ActsContext.Provider>,
    ).container;
    const at = (run: string) => [...c.querySelectorAll(`[data-run=${run}] .dy-acts .btn`)].map((b) => b.textContent);
    expect([at('run-a'), at('run-c'), at('run-b')]).toEqual([['Steer', 'Stop', 'Open'], ['Restart', 'Notes'], []]);
    fireEvent.click(c.querySelector('[data-run=run-a] .dy-acts button')!);
    const field = c.querySelector('.dy-steer input') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Ship it' } });
    fireEvent.submit(c.querySelector('.dy-steer')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/runs/run-a/steer', method: 'POST', body: { text: 'Ship it' } });
    expect(c.querySelector('.dy-steer')).toBeNull();
    fireEvent.click([...c.querySelectorAll('[data-run=run-a] .dy-acts button')].find((b) => b.textContent === 'Stop')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/runs/run-a/stop', method: 'POST' });
    expect(refreshed).toBe(1);
  });

  test('a stopped run restarts from its lane', async () => {
    const sent = wire(() => ({}));
    const c = drawIn(
      <ActsContext.Provider value={acts()}>
        <FloorView view={FLOOR} />
      </ActsContext.Provider>,
    ).container;
    fireEvent.click(c.querySelector('[data-run=run-c] .dy-acts button')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/items', method: 'PUT', body: { item: 'SW-3', delegate: true } });
  });

  test('by program, lanes sit under their program by name, and the lanes under none last', () => {
    const c = drawIn(<FloorView view={{ ...FLOOR, group: 'program' }} />).container;
    expect([...c.querySelectorAll('.dy-grp')].map((g) => [g.querySelector('h2 span')?.textContent, [...g.querySelectorAll('.dy-row')].map((r) => r.getAttribute('data-run'))])).toEqual([
      ['Shop', ['run-a', 'run-b']],
      ['No program', ['run-c']],
    ]);
  });

  test('the side panel opens on asking: delivered jobs with repeats folded, and runs stopped on an earlier day with Restart', () => {
    const c = drawIn(<FloorView view={FLOOR} />).container;
    expect(c.querySelector('.fl-past')).toBeNull();
    const open = [...c.querySelectorAll('.fl-tools button')].find((b) => b.textContent?.startsWith('Delivered'))!;
    expect(open.textContent).toBe('Delivered21 stopped earlier');
    fireEvent.click(open);
    expect([...c.querySelectorAll('.fl-dl')].map((d) => [d.querySelector('b')?.textContent, d.querySelector('.fl-when')?.textContent])).toEqual([
      ['goals', '3 times, Nov 29, 9:00 AM to 9:00 AM'],
      ['budget', 'yesterday, 9:00 AM'],
    ]);
    expect(c.querySelector('.fl-st-l')?.textContent).toBe('Last: added a note: the cache warms on deploy');
    expect([...c.querySelectorAll('.fl-st-a .btn')].map((b) => b.textContent)).toEqual(['Restart', 'Read its notes']);
    fireEvent.click(c.querySelector('.fl-past [aria-label=Close]')!);
    expect(c.querySelector('.fl-past')).toBeNull();
  });

  test('an act is a mark on its lane, a lane with no hold that day reads by its title, and jobs fold into one line apart', () => {
    const asked = { ...lane, id: 'sess-1', href: '/runs/sess-1', title: 'Why is the checkout test flaky?', state: 'idle' as const, status: 'idle 20 m', tag: 'idle', life: { from: 0.4, to: 0.5 }, spans: [], marks: [{ at: 0.45, words: '10:48 AM · SW-2: added a note' }] };
    const job = (id: string, from: number) => ({ ...lane, id, href: `/runs/${id}`, title: 'close-shipped', state: 'finished' as const, status: 'finished 6:00 AM', tag: 'done', life: { from, to: from + 0.01 }, spans: [], job: 'routine' as const, words: `close-shipped, ${id}` });
    const c = drawIn(<FloorView view={{ ...FLOOR, day: { ...FLOOR.day, rows: [...FLOOR.day.rows, asked], jobs: [job('job-1', 0.25), job('job-2', 0.6)] } }} />).container;
    const mark = c.querySelector('[data-run=sess-1] .dy-tr .dy-mark') as HTMLElement;
    expect([mark.title, mark.style.left]).toEqual(['10:48 AM · SW-2: added a note', '45.000%']);
    expect(c.querySelector('[data-run=sess-1] .dy-t')?.textContent).toBe('Why is the checkout test flaky?');
    expect(c.querySelector('[data-run=sess-1] .dy-bar')).toBeNull();
    // Folded, the jobs are one line of when each ran; opened, each has a lane that leads to its run.
    const jobs = c.querySelector('section.dy-jobs') as HTMLElement;
    expect([jobs.querySelector('.dy-fold')?.getAttribute('aria-expanded'), jobs.querySelector('.dy-gn')?.textContent, jobs.querySelector('[data-jobs]')?.getAttribute('data-jobs')]).toEqual(['false', '2', '2']);
    expect([...jobs.querySelectorAll('.dy-tr .dy-bar')].map((a) => a.getAttribute('title'))).toEqual(['close-shipped, job-1', 'close-shipped, job-2']);
    expect(jobs.querySelector('[data-run]')).toBeNull();
    fireEvent.click(jobs.querySelector('.dy-fold')!);
    expect([...jobs.querySelectorAll('[data-run]')].map((r) => r.getAttribute('data-run'))).toEqual(['job-1', 'job-2']);
    expect(jobs.querySelector('[data-run=job-1] a[href="/runs/job-1"]')).not.toBeNull();
    // A job is never one of the sessions above.
    expect([...c.querySelectorAll('.dy-row[data-run]')].filter((r) => !jobs.contains(r)).map((r) => r.getAttribute('data-run'))).toEqual(['run-a', 'run-c', 'run-b', 'sess-1']);
  });

  test('says when no agent ran here today', () => {
    const c = drawIn(<FloorView view={{ ...FLOOR, head: [{ text: 'No agent ran today.' }], day: { ...FLOOR.day, rows: [] }, earlier: [], delivered: [], filtered: true }} />).container;
    expect(c.querySelector('.dy-empty')?.textContent).toBe('No agent worked here today.');
  });

  test('the pager steps to the day before with agents, and its calendar marks each day agents ran', () => {
    const c = drawIn(<FloorView view={FLOOR} />).container;
    const pager = c.querySelector('.fl-pager')!;
    expect(pager.querySelector('a[title="Thu, Dec 10"]')?.getAttribute('href')).toBe('/floor?day=2026-12-10');
    expect(pager.querySelector('[aria-disabled=true]')?.getAttribute('aria-label')).toBe('Day after: none');
    expect(pager.lastElementChild?.textContent).toBe('Now');
    fireEvent.click([...pager.querySelectorAll('button')].find((b) => b.textContent === 'Today')!);
    const ran = [...c.querySelectorAll('.cal-d.ran')].map((d) => [d.textContent, d.getAttribute('href')]);
    expect(ran).toEqual([
      ['10', '/floor?day=2026-12-10'],
      ['12', '/floor'],
    ]);
    expect(c.querySelector('.cal-d[aria-current=date]')?.textContent).toBe('12');
    expect(c.querySelectorAll('.cal-d.off')).toHaveLength(19);
    fireEvent.click(c.querySelector('[aria-label="Month before"]')!);
    expect([...c.querySelectorAll('.cal-d.ran')].map((d) => d.textContent)).toEqual(['30']);
    expect((c.querySelector('[aria-label="Month before"]') as HTMLButtonElement).disabled).toBe(true);
  });

  test('a day that is over has no now line, and Now leads back to today', () => {
    const view = { ...FLOOR, day: { ...FLOOR.day, now: null }, pager: { ...FLOOR.pager, day: '2026-12-10', label: 'Thu, Dec 10', next: { href: '/floor', label: 'Today' } } };
    const c = drawIn(<FloorView view={view} />).container;
    expect(c.querySelector('.dy-now')).toBeNull();
    expect([...c.querySelectorAll('.fl-pager a')].find((a) => a.textContent === 'Now')?.getAttribute('href')).toBe('/floor');
  });
});

describe('the agents', () => {
  test('the list draws each agent, how it stands, and what it holds; an empty one says why', () => {
    const view: ViewOf<'agents'> = { kind: 'agents', sentence: '1 agent', owners: [], statuses: [{ label: 'All', href: '/agents', pressed: true }], rows: [{ id: 'agt_1', name: 'beacon', client: 'claude-code', person: { id: 'u-ada', name: 'Ada Example' }, host: 'studio-mac', status: 'working', statusText: 'working, 1 run', holds: ['BCN-1'], month: '$1.12' }], empty: null };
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
      identity: { client: 'claude-code', person: { id: 'u-ada', name: 'Ada Example' }, host: 'studio-mac', since: 'Dec 1', lastCalled: 'never' },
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
