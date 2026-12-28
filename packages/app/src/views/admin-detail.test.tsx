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
  access: { rows: [{ name: 'Ada', who: { id: 'u1', name: 'Ada' }, sub: 'Owner', href: '/admin/people/u1', can: ['yes', 'yes', 'yes', 'yes', 'yes', 'yes', 'yes'] }, { name: 'Bo', who: { id: 'u2', name: 'Bo' }, sub: 'Viewer · a person', can: ['yes', 'no', 'no', 'no', 'no', 'no', 'own'] }], rule: 'Only the owner deletes diagrams.' },
  diagrams: [{ id: 'd1', name: 'Port map', href: '/w/harbor/port-map', sub: 'Made by Ada', disk: disk.bar, bytes: '10 KB', views: 3, score: '92', versions: 4, comments: '1', reaches: '2 people', changed: 'Today', move: '/api/v1/documents/d1/move', remove: { label: 'Delete', method: 'DELETE', url: '/api/v1/documents/d1', tone: 'danger', confirm: 'Delete Port map?' } }],
  targets: [{ slug: 'dock', name: 'Dock' }],
  kinds: { note: 'Kinds of work.', lines: [{ address: 'harbor/tasks', name: 'Tasks', href: '/w/harbor/work/tasks', stages: 'todo, doing, done', summary: 'Nobody takes items', nobody: true, gates: [] }] },
  flows: { in: { lines: [], waiting: 0, note: '', none: 'No connectors.' }, out: { lines: [], waiting: 0, note: '', none: 'No publications.' } },
  settings: [['Guest links', 'Allowed']],
  recent: [{ when: 'Today', name: 'Port map', href: '/w/harbor/port-map', message: 'moved the gate', by: 'Ada' }],
  ...o,
});

describe('one space in the admin console', () => {

  test('Move sends the picked space, and Delete asks first', async () => {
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
    sum: 'Bo owns 1 space.',
    owned: [],
    memberships: [{ slug: 'harbor', href: '/admin/w/harbor', name: 'Harbor', tone: 'team', sub: 'Team', role: 'author', via: 'a grant to Bo', diagrams: '2' }],
    ...o,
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
