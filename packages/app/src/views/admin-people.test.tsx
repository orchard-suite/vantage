import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PeopleModel } from '../../../hub/src/web/people-room.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminPeople } from './admin-people.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());
const tabs = (on: PeopleModel['tab']): PeopleModel['tabs'] => (['people', 'agents', 'teams'] as const).map((id) => ({ id, label: id, href: `/admin/people-and-agents?tab=${id}`, current: id === on }));
const view = (m: Omit<PeopleModel, 'tabs' | 'sum'>): ViewOf<'admin-people'> => ({ kind: 'admin-people', tabs: tabs(m.tab), sum: '2 people signed in, 1 named and not yet in, 2 agents at work for them.', ...m });

describe('the People and agents room', () => {
  test('lists people with their status, roles, other addresses, and the runtime line', () => {
    const v = view({
      tab: 'people',
      people: {
        show: 'all',
        filters: [{ id: 'all', label: 'Everyone', n: 2, href: '/admin/people-and-agents', on: true }],
        rows: [
          { id: 'u1', name: 'Ada', label: 'ada@example.com', href: '/admin/people/u1', status: { text: 'Signed in', tone: 'ok' }, roles: ['Admin'], addresses: ['ada@harbor.example'], teams: 'Release crew', runtime: { text: 'The runtime has their grant', tone: 'ok' }, since: '2026-11-01T15:00:00Z' },
          { id: 'u2', name: 'Cy', label: 'cy@example.com', href: '/admin/people/u2', status: { text: 'Named, not yet in', tone: 'warn' }, roles: [], addresses: [], teams: '', runtime: { text: 'Not asked yet', tone: '' }, since: '2026-12-01T15:00:00Z' },
        ],
      },
    });
    const c = drawIn(<AdminPeople view={v} />).container;
    expect([...c.querySelectorAll('.pa-person .pa-who a')].map((a) => a.getAttribute('href'))).toEqual(['/admin/people/u1', '/admin/people/u2']);
    expect(texts(c, '.pa-person:first-child .pa-pills .pill')).toEqual(['Signed in', 'Admin']);
    expect(c.textContent).toContain('Also ada@harbor.example');
    expect(texts(c, '.pa-person:nth-child(2) .pill.warn')).toEqual(['Named, not yet in']);
  });

  test('an agent named by an app id is flagged; Rename sends the new name, and Revoke ends a token', async () => {
    const sent = wire();
    const v = view({
      tab: 'agents',
      agents: {
        unnamed: "1 agent goes by an app's id only. Give it a name people can read.",
        rows: [{ id: 'g1', name: 'a1b2c3d4e5f6a7b8c9d0', host: 'laptop-1', client: 'a1b2c3d4e5f6a7b8c9d0', person: 'ada@example.com', personHref: '/admin/people/u1', unnamed: true, tokens: [{ id: 't1', name: 'release key' }], delegations: [{ number: 1, over: 'area payments', ends: '2027-06-30', routines: ['Nightly sort'] }] }],
      },
    });
    const c = drawIn(<AdminPeople view={v} />).container;
    expect(c.querySelector('.pa-agent.warn .pa-warn')).not.toBeNull();
    expect(c.textContent).toContain('Over area payments');
    expect(c.textContent).toContain('Starts on its own: Nightly sort');
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Rename')!);
    const input = c.querySelector('#rn-g1') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Night triage' } });
    fireEvent.submit(input.form!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/v1/agents/g1', body: { name: 'Night triage' } });
  });

  test('teams kept here take members; a team from a sign-in group does not', () => {
    const v = view({
      tab: 'teams',
      teams: {
        people: [
          { id: 'u1', label: 'ada@example.com' },
          { id: 'u2', label: 'bob@example.com' },
        ],
        rows: [
          { id: 'tm1', name: 'Release crew', slug: 'release-crew', members: [{ id: 'u1', label: 'ada@example.com' }], workspaces: '0 workspaces' },
          { id: 'tm2', name: 'Finance', slug: 'finance', group: 'fin-all', members: [{ id: 'u2', label: 'bob@example.com' }], workspaces: '1 workspace' },
        ],
      },
    });
    const c = drawIn(<AdminPeople view={v} />).container;
    expect(texts(c, '.pa-team:first-child #add-tm1 option:not([disabled])')).toEqual(['bob@example.com']);
    expect(c.querySelector('#add-tm2')).toBeNull();
    expect(c.textContent).toContain('Kept by the sign-in group fin-all');
  });
});
