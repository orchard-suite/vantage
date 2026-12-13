import { withDom } from '../testing/dom.ts';
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminPerson, AdminWorkspace } from './admin-detail.tsx';
import { normalAddress } from '../../../hub/src/auth/address.ts';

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

const disk = { bar: { parts: [{ part: 'history' as const, pct: 100 }] }, key: [] };
const API = '/api/v1/admin/workspaces/harbor';

const workspace = (o: Partial<ViewOf<'admin-workspace'>> = {}): ViewOf<'admin-workspace'> => ({
  kind: 'admin-workspace',
  slug: 'harbor',
  name: 'Harbor',
  owner: 'Team, owned by Ada',
  sub: ['2 diagrams'],
  live: true,
  calls: [{ label: 'Archive', method: 'POST', url: `${API}/archive`, confirm: 'Archive Harbor?' }],
  sum: 'Harbor holds 2 diagrams.',
  disk,
  tiles: [],
  access: { rows: [{ name: 'Ada', who: { id: 'u1', name: 'Ada' }, sub: 'Owner', href: '/admin/people/u1', can: ['yes', 'yes', 'yes', 'yes', 'yes', 'yes'] }, { name: 'Bo', who: { id: 'u2', name: 'Bo' }, sub: 'Viewer · a person', can: ['yes', 'no', 'no', 'no', 'no', 'own'] }], rule: 'Only the owner deletes diagrams.' },
  diagrams: [{ id: 'd1', name: 'Port map', href: '/w/harbor/port-map', sub: 'Made by Ada', disk: disk.bar, bytes: '10 KB', views: 3, score: '92', versions: 4, comments: '1', reaches: '2 people', changed: 'Today', move: '/api/v1/documents/d1/move', remove: { label: 'Delete', method: 'DELETE', url: '/api/v1/documents/d1', tone: 'danger', confirm: 'Delete Port map?' } }],
  targets: [{ slug: 'dock', name: 'Dock' }],
  kinds: { note: 'Kinds of work.', lines: [{ address: 'harbor/tasks', name: 'Tasks', href: '/w/harbor/work/tasks', stages: 'todo, doing, done', summary: 'Nobody takes items', nobody: true, gates: [] }] },
  flows: { in: { lines: [], waiting: 0, note: '', none: 'No connectors.' }, out: { lines: [], waiting: 0, note: '', none: 'No publications.' } },
  settings: [['Guest links', 'Allowed']],
  recent: [{ when: 'Today', name: 'Port map', href: '/w/harbor/port-map', message: 'moved the gate', by: 'Ada' }],
  ...o,
});

describe('one workspace in the admin console', () => {
  test('draws who can do what, the diagrams, the kinds of work, its settings, and its latest versions', () => {
    const c = drawIn(<AdminWorkspace view={workspace()} />).container;
    expect(texts(c, '.access thead th').slice(1)).toHaveLength(6);
    expect(texts(c, '.access tbody tr:nth-child(2) .can')).toEqual(['Yes', 'No', 'No', 'No', 'No', 'Their own']);
    expect(c.querySelector('.access tbody a')?.getAttribute('href')).toBe('/admin/people/u1');
    expect(c.querySelector('.sec-note a')?.getAttribute('href')).toBe('/settings/spaces/harbor#sp-members');
    expect(c.querySelector('.drow .l-name a')?.getAttribute('href')).toBe('/w/harbor/port-map');
    expect(c.querySelector('.flow .bad-ink')?.textContent).toBe('Nobody takes items');
    expect(texts(c, '.rules dt')).toEqual(['Guest links']);
    expect(c.querySelector('.recent li')?.textContent).toContain('Port map: moved the gate');
    expect(texts(c, '.phead a.btn')).toEqual(['Open', 'Members']);
  });

  test('out of service, it offers no Open or Members, and shows when it purges', () => {
    const c = drawIn(<AdminWorkspace view={workspace({ live: false, purge: { text: 'Purges 2026-12-20', tone: 'bad' } })} />).container;
    expect(texts(c, '.phead a.btn')).toEqual([]);
    expect(c.querySelector('.phead .pill.bad')?.textContent).toBe('Purges 2026-12-20');
  });

  test('Move sends the picked workspace, and Delete asks first', async () => {
    const sent = wire();
    const c = drawIn(<AdminWorkspace view={workspace()} />).container;
    fireEvent.change(c.querySelector('#mv-d1')!, { target: { value: 'dock' } });
    fireEvent.submit(c.querySelector('.admin-move')!);
    await settle();
    const asked: string[] = [];
    window.confirm = (q?: string) => {
      asked.push(q ?? '');
      return asked.length > 1;
    };
    fireEvent.click(button(c, 'Delete'));
    await settle();
    fireEvent.click(button(c, 'Delete'));
    await settle();
    expect(asked).toEqual(['Delete Port map?', 'Delete Port map?']);
    expect(sent).toEqual([
      { url: '/api/v1/documents/d1/move', method: 'POST', body: { workspace: 'dock' } },
      { url: '/api/v1/documents/d1', method: 'DELETE', body: undefined },
    ]);
  });

  test('a call on the workspace asks before it sends', async () => {
    const sent = wire();
    window.confirm = () => false;
    const c = drawIn(<AdminWorkspace view={workspace()} />).container;
    fireEvent.click(button(c, 'Archive'));
    await settle();
    expect(sent).toEqual([]);
    window.confirm = () => true;
    fireEvent.click(button(c, 'Archive'));
    await settle();
    expect(sent).toEqual([{ url: `${API}/archive`, method: 'POST', body: undefined }]);
  });
});

describe('one person in the admin console', () => {
  const person = (o: Partial<ViewOf<'admin-person'>> = {}): ViewOf<'admin-person'> => ({
    kind: 'admin-person',
    id: 'u2',
    name: 'Bo',
    who: normalAddress('user@example.com')!,
    email: 'user@example.com',
    since: 'Here since March',
    pills: [{ text: 'Admin', tone: 'info' }],
    self: false,
    viewAs: true,
    calls: [{ label: 'Take admin away', method: 'PUT', url: '/api/v1/admin/people/u2/admin', body: { admin: false }, confirm: 'Take admin from Bo?' }],
    sum: 'Bo owns 1 workspace.',
    owned: [],
    memberships: [{ slug: 'harbor', href: '/admin/w/harbor', name: 'Harbor', tone: 'team', sub: 'Team', role: 'author', via: 'a grant to Bo', diagrams: '2' }],
    ...o,
  });

  test('draws their rights, what they can open, View as, and the reach link', () => {
    const c = drawIn(<AdminPerson view={person()} />).container;
    expect(c.querySelector('.phead .psub a')?.getAttribute('href')).toBe('/admin/organization?tab=access&person=u2');
    expect(c.querySelector('.phead form')).not.toBeNull();
    expect(c.querySelector('#s-member')?.parentElement?.querySelector('.pill.info')?.textContent).toBe('Author');
    expect(c.querySelector('.m-cols')?.getAttribute('href')).toBe('/admin/w/harbor');
    expect(c.querySelector('.m-cols')?.textContent).toContain('through a grant to Bo');
  });

  test('yourself: no View as, and a You mark', () => {
    const c = drawIn(<AdminPerson view={person({ self: true, viewAs: false, calls: [] })} />).container;
    expect(c.querySelector('.phead form')).toBeNull();
    expect(texts(c, '.phead .pill')).toContain('You');
  });

  test('a change to their rights asks first and sends its body', async () => {
    const sent = wire();
    window.confirm = () => true;
    const c = drawIn(<AdminPerson view={person()} />).container;
    fireEvent.click(button(c, 'Take admin away'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/people/u2/admin', method: 'PUT', body: { admin: false } }]);
  });
});
