import { withDom } from '../testing/dom.ts';
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FlowsModel } from '../../../hub/src/web/admin-flows.ts';
import type { WsRow } from '../../../hub/src/web/admin-view.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminFlows, AdminHub, AdminOverview, AdminPeople, AdminWorkspaces } from './admin-console.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

// The DOM exists only once the file's tests begin, so the real confirm is kept then.
let realConfirm: typeof window.confirm;
beforeAll(() => {
  realConfirm = window.confirm;
});
afterEach(() => {
  window.confirm = realConfirm;
});

const disk = { bar: { parts: [{ part: 'history' as const, pct: 60 }, { part: 'renders' as const, pct: 40 }], label: '10 KB on disk by kind' }, key: [{ part: 'history' as const, label: 'Versions', bytes: '6 KB' }] };

const ws = (o: Partial<WsRow> = {}): WsRow => ({ slug: 'harbor', name: 'Harbor', tone: 'team', sub: 'Team, owned by Ada · 1 grant', marks: [{ text: '1 in' }], disk: disk.bar, bytes: '10 KB', diagrams: 2, views: 3, people: 2, changed: 'Today', ...o });

const overview: ViewOf<'admin-overview'> = {
  kind: 'admin-overview',
  health: { words: 'Answering, with a lag', parts: [{ tone: 'warn', text: 'Database 300 ms' }, { tone: 'ok', text: 'No job waits' }] },
  stats: [{ n: '3', label: 'workspaces', href: '/admin/workspaces' }],
  acts: { span: 'last 2 days', label: 'Acts on work items per day', big: '5', today: 'today: 2 by people, 3 by agents, 0 by tokens', bars: [{ pct: 100, agents: 3, tokens: 0, people: 2, title: '2026-12-04: 2 by people' }], ends: ['12-03', '12-04'], totals: { people: '2', agents: '3', tokens: '0' }, apart: 'Not drawn: 4 by imports.' },
  disk: { ...disk, total: '10 KB' },
  needs: { count: '4 of 6 findings', lines: [{ severity: 'high', title: 'Nobody approves Harbor', detail: 'Name an approver.', href: '/admin/governance', button: 'Open' }] },
  recent: [{ who: 'user@example.com', what: 'made an admin', target: 'Bo', at: '2026-12-04T15:00:00.000Z', when: 'Yesterday' }],
};

const flows: FlowsModel = {
  in: {
    lines: [{ id: 'c1', name: 'Azure', system: 'azure', what: 'azure', where: { name: 'Harbor', href: '/admin/w/harbor', word: 'into' }, lines: ['Reads Prod'], last: { failed: true, text: 'Failed 2 minutes ago' }, tail: 'Signs in as app-azure, added by Ada.', settings: [['url', 'https://example.com']], pill: { text: 'Waits for you', tone: 'warn' }, acts: [{ label: 'Approve', method: 'POST', url: '/api/v1/admin/connectors/c1/approve', tone: 'primary' }, { label: 'Stop', method: 'POST', url: '/api/v1/admin/connectors/c1/stop' }] }],
    waiting: 1,
    note: 'Connectors read a system outside the hub.',
    none: 'No connectors yet.',
  },
  out: { lines: [{ id: 'p1', name: 'Wiki', system: 'confluence', what: 'Map', lines: [], last: { failed: false, text: 'Never ran' }, tail: 'Set up by Ada.', settings: [], pill: { text: 'Approved', tone: 'ok' }, acts: 'off' }], waiting: 0, note: 'Publications send pictures out.', none: 'No publications yet.' },
};

describe('the admin Overview', () => {
  test('draws health, the acts chart, the disk, what needs an admin, and recent acts', () => {
    const c = drawIn(<AdminOverview view={overview} />).container;
    expect(c.querySelector('.st-health b')?.textContent).toBe('Answering, with a lag');
    expect(texts(c, '.st-hp.warn')).toEqual(['Database 300 ms']);
    expect(c.querySelector('.st-bars')?.getAttribute('aria-label')).toBe('Acts on work items per day');
    expect((c.querySelector('.st-bars i') as HTMLElement).style.height).toBe('100%');
    expect(c.querySelector('.disk')?.getAttribute('aria-label')).toBe('10 KB on disk by kind');
    expect(c.querySelector('.st-find a')?.getAttribute('href')).toBe('/admin/governance');
    expect(c.querySelector('.st-hsec .n')?.textContent).toBe('4 of 6 findings');
    expect(c.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-04T15:00:00.000Z');
  });
});

describe('admin Workspaces', () => {
  test('draws the map with its tiles, the ranked list, and what is out of service', () => {
    const m: ViewOf<'admin-workspaces'> = { kind: 'admin-workspaces', total: '10 KB', count: 2, diagrams: 2, disk, purging: 1, map: { tiles: [{ href: '/admin/w/harbor', bytes: 10, tone: 'team', name: 'Harbor', lines: [['10 KB', ' · 2 diagrams']], tags: [{ text: '1 in' }], title: 'Harbor: 10 KB' }], rest: 'Only in the list below: 1 empty workspace.' }, live: [ws()], off: [ws({ slug: 'old', name: 'Old', tone: 'off', marks: [{ text: 'Deleted, purges 2026-12-20', tone: 'bad' }] })] };
    const c = drawIn(<AdminWorkspaces view={m} />).container;
    expect(c.querySelectorAll('.a-map')).toHaveLength(2);
    expect(c.querySelector('.map-wide .a-tile.team')?.getAttribute('href')).toBe('/admin/w/harbor');
    expect(c.querySelector('.attn .pill.bad')?.textContent).toBe('1 workspace deleted, purges soon');
    expect(texts(c, 'section[aria-labelledby=s-off] .l-name b')).toEqual(['Old']);
    expect(c.querySelector('.map-key')?.textContent).toContain('Only in the list below: 1 empty workspace.');
  });

  test('a search draws what it found in workspaces, people, and diagram names', () => {
    const m: ViewOf<'admin-workspaces'> = { kind: 'admin-workspaces', find: { query: 'map', workspaces: [ws()], people: [], diagrams: [{ name: 'Port map', href: '/w/harbor/port-map', space: { name: 'Harbor', href: '/admin/w/harbor' }, maker: 'user@example.com', changed: 'today' }] } };
    const c = drawIn(<AdminWorkspaces view={m} />).container;
    expect(c.querySelector('.phead h1')?.textContent).toBe('Found for “map”');
    expect(texts(c, '.tally')).toEqual(['1', '0', '1']);
    expect(c.querySelector('.found a')?.getAttribute('href')).toBe('/w/harbor/port-map');
    expect((c.querySelector('#adm-q') as HTMLInputElement).value).toBe('map');
  });
});

describe('admin People', () => {
  test('ranks everyone, each a link to their page with their rights', () => {
    const m: ViewOf<'admin-people'> = { kind: 'admin-people', active: 1, granted: true, rows: [{ id: 'u1', name: 'Ada', email: 'user@example.com', pills: [{ text: 'Admin', tone: 'info' }], disk: disk.bar, bytes: '10 KB', owns: 1, diagrams: 2, made: 3, alsoOpens: 0 }] };
    const c = drawIn(<AdminPeople view={m} />).container;
    expect(c.querySelector('.a-row')?.getAttribute('href')).toBe('/admin/people/u1');
    expect(texts(c, '.l-marks .pill.info')).toEqual(['Admin']);
    expect(c.querySelector('.phead .psub')?.textContent).toContain('Only admins and the people you let make team workspaces');
  });
});

describe('admin Connectors and publications', () => {
  test('draws both sides with what waits, and Approve calls the admin API', async () => {
    const sent = wire();
    const m: ViewOf<'admin-flows'> = { kind: 'admin-flows', sub: ['1 connector'], needs: ['1 connector waits for approval'], flows };
    const c = drawIn(<AdminFlows view={m} />).container;
    expect(texts(c, '.attn .pill.warn')).toEqual(['1 connector waits for approval']);
    expect(c.querySelector('#f-in .pill.warn')?.textContent).toBe('1 waiting');
    expect(c.querySelector('.flow .bad-ink')?.textContent).toBe('Failed 2 minutes ago');
    expect(c.querySelector('#f-out')?.parentElement?.querySelector('.flow-acts')?.textContent).toBe('Workspace disabled');
    fireEvent.click(button(c, 'Approve'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/connectors/c1/approve', method: 'POST', body: undefined }]);
  });
});

describe('admin Hub settings', () => {
  test('pins a workspace, moves it, lets people hide pins, and saves the whole setting', async () => {
    const sent = wire();
    const m: ViewOf<'admin-hub'> = { kind: 'admin-hub', favorites: { pinned: [{ workspace: 'harbor', at: 1 }], hideable: false }, targets: [{ slug: 'harbor', name: 'Harbor' }, { slug: 'dock', name: 'Dock' }], rules: [['Guest links', 'Allowed']] };
    const c = drawIn(<AdminHub view={m} />).container;
    expect(texts(c, '.rules dt')).toEqual(['Guest links']);
    fireEvent.click(button(c, 'Pin a workspace'));
    const pins = c.querySelectorAll('.fav-pin');
    expect(pins).toHaveLength(2);
    fireEvent.change(pins[1]!.querySelector('select')!, { target: { value: 'dock' } });
    fireEvent.change(pins[1]!.querySelector('input')!, { target: { value: '0' } });
    fireEvent.click(c.querySelector('.fav-hide input')!);
    fireEvent.click(button(pins[0]!, 'Remove'));
    fireEvent.submit(c.querySelector('.fav-form')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/favorites', method: 'PUT', body: { pinned: [{ workspace: 'dock', at: 0 }], hideable: true } }]);
  });
});
