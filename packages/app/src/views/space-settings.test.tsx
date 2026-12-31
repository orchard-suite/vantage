import { withDom } from '../testing/dom.ts';
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SpaceSettingsView } from './space-settings.tsx';

withDom();
withWire();

type Space = ViewOf<'space-settings'>;

const API = '/api/v1/workspaces/harbor';
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

const owner = (o: Partial<Space> = {}): Space => ({
  kind: 'space-settings',
  slug: 'harbor',
  name: 'Harbor',
  spaceKind: 'team',
  sub: 'Members, work, connectors, publishing, and who approves its decisions.',
  general: {
    name: 'Harbor',
    rename: 'Harbor',
    owner: { who: 'Ada (user@example.com)', team: true, handOver: true },
    place: { area: false, edit: true, scopeId: null, programId: null, level: 'internal', levelWho: 'everyone in the organization', levels: ['general', 'internal', 'restricted'], workKind: null, scopes: [{ id: 'retail', name: 'Retail', kind: 'department' }], kinds: [{ address: 'harbor/shipment', name: 'Shipment' }] },
    keeping: { edit: true, keep: 20, guest: true, hubGuest: true, area: false },
  },
  members: {
    team: true,
    roles: ['viewer', 'author'],
    author: true,
    gives: true,
    count: 2,
    rows: [
      { key: 'owner:ada', name: 'Ada', face: 'user', detail: 'user@example.com', how: { owner: true }, role: 'author', starts: { always: true } },
      { key: 'g1', name: 'Bo', face: 'user', detail: 'bo@example.com', how: { tree: 'Harbor team' }, role: 'viewer', starts: { on: false }, pick: { who: 'bo@example.com', roles: ['viewer', 'author'] }, remove: { url: `${API}/grants/g1`, label: 'Remove', confirm: 'Remove Bo from Harbor?' } },
    ],
    deletes: { rule: 'makers', edit: true },
  },
  kinds: { add: true, list: [{ address: 'harbor/shipment', name: 'Shipment', flow: '/w/harbor/flow/shipment', items: 3 }] },
  connectors: { approval: false, cards: [{ id: 'c1', name: 'Azure', connector: 'push', line: 'push / azure', clientId: 'app-azure', counts: { entities: 4, relations: 2, bound: 1 }, pill: { tone: 'ok', text: 'Healthy' }, last: 'Last run 2 minutes ago', runs: 'Runs every 60 minutes', run: `${API}/connectors/c1/run` }] },
  publications: { approval: true, lines: [] },
  notify: { edit: true, to: 'bo@example.com', kinds: [{ kind: 'drift', words: 'A picture drifts from its source', on: true }, { kind: 'review', words: 'A review is asked', on: false }] },
  journal: { team: true, setting: 'journal', on: false, owner: true },
  authority: { layer: 'workspace:harbor', canEdit: true, rulers: ['owner'], fields: [{ label: 'Who rules', value: 'owner', from: 'set by this space' }], own: { rulers: ['owner'] }, audience: [{ who: 'user@example.com', role: 'owner' }] },
  access: { api: API, readOnly: { on: false, why: 'Nobody can change it while this is on.', usable: true }, archive: { why: 'Hides it from every list.', usable: true, confirm: 'Archive Harbor?' } },
  ...o,
});

const said: string[] = [];
// The DOM exists only once the file's tests begin, so the real confirm is kept then.
let realConfirm: typeof window.confirm;
beforeAll(() => {
  realConfirm = window.confirm;
});
const answer = (yes: boolean): void => {
  window.confirm = (q?: string) => {
    said.push(q ?? '');
    return yes;
  };
};
afterEach(() => {
  window.confirm = realConfirm;
  said.length = 0;
});

describe("a space's settings, for its owner", () => {
  test('an old link to the Activity section here opens the space’s own', () => {
    history.replaceState(null, '', '/settings/spaces/harbor#sp-activity');
    drawIn(<SpaceSettingsView view={owner()} />);
    expect(`${location.pathname}${location.hash}`).toBe('/w/harbor/activity');
  });

  test('removing a member asks first, and a no sends nothing', async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    answer(false);
    fireEvent.click(button(c, 'Remove'));
    answer(true);
    fireEvent.click(button(c, 'Remove'));
    await settle();
    expect(said).toEqual(['Remove Bo from Harbor?', 'Remove Bo from Harbor?']);
    expect(sent).toEqual([{ url: `${API}/grants/g1`, method: 'DELETE', body: undefined }]);
  });

  test('where it sits: a scope left empty sends null, and a level saves at once', async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    fireEvent.submit(c.querySelector('#sp-scope')!.closest('form')!);
    fireEvent.change(c.querySelector('#sp-work')!, { target: { value: 'harbor/shipment' } });
    fireEvent.submit(c.querySelector('#sp-work')!.closest('form')!);
    fireEvent.click(button(c, 'Restricted'));
    await settle();
    expect(sent).toEqual([
      { url: `${API}/scope`, method: 'PUT', body: { scope: null } },
      { url: `${API}/scope`, method: 'PUT', body: { workKind: 'harbor/shipment' } },
      { url: `${API}/scope`, method: 'PUT', body: { level: 'restricted' } },
    ]);
  });

  test('versions kept, guest links, and notices save as the settings the API reads', async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    expect((c.querySelector('#sp-keep') as HTMLInputElement).value).toBe('20');
    fireEvent.submit(c.querySelector('#sp-keep')!.closest('form')!);
    fireEvent.click(button(c, 'Off'));
    const notify = c.querySelector('#sp-notify form') as HTMLFormElement;
    fireEvent.change(notify.querySelector('[name=to]')!, { target: { value: 'bo@example.com, group:ops chain:night' } });
    fireEvent.submit(notify);
    await settle();
    expect(sent).toEqual([
      { url: API, method: 'PATCH', body: { settings: { retentionVersions: 20 } } },
      { url: API, method: 'PATCH', body: { settings: { guestLinks: false } } },
      { url: API, method: 'PATCH', body: { settings: { notifications: { to: [{ person: 'bo@example.com' }, { group: 'ops' }, { chain: 'night' }], kinds: ['drift'] } } } },
    ]);
  });

  test('read-only flips through its route; a live copy holds it and asks before it switches over', async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    fireEvent.click(button(c, 'Make read-only'));
    await settle();
    expect(sent).toEqual([{ url: `${API}/read-only`, method: 'PUT', body: { on: true } }]);
    const copy = owner({
      lock: { mirror: { tracker: 'Jira', project: 'SHOP' } },
      access: { api: API, readOnly: { on: false, why: 'This is a copy from another tool.', usable: false }, source: { tracker: 'Jira', live: true, project: 'SHOP', line: 'example.atlassian.net', notCarried: ['Workflow: Review'], switchOver: 'Switch over from Jira SHOP?' } },
    });
    const d = drawIn(<SpaceSettingsView view={copy} />).container;
    expect(d.querySelector('.alert')?.textContent).toBe('Copied from Jira project SHOP. Edit it there until you switch over.');
    expect(button(d, 'Make read-only').disabled).toBe(true);
    expect(d.querySelector('#sp-access summary')?.textContent).toBe('Setup from Jira that did not copy (1)');
    answer(true);
    fireEvent.click(button(d, 'Switch over'));
    await settle();
    expect(said).toEqual(['Switch over from Jira SHOP?']);
    expect(sent[1]).toEqual({ url: `${API}/mirror`, method: 'DELETE', body: undefined });
  });

  test('a copy says how much of what its team uses comes across, who has no account, and what could not be read', () => {
    const report = {
      read: '2026-12-01T15:00:00.000Z',
      across: 199,
      total: 200,
      parts: [{ part: 'filters' as const, lines: [{ name: 'Dusty', answer: 'not used' as const, says: 'Last used 2020-01-01.' }, { name: 'Late work', answer: 'no answer yet' as const, says: 'It cannot be read here.' }] }],
      people: { count: 2, open: 3, names: [{ name: 'Zed', open: 3 }, { name: 'Cy', open: 0 }] },
      unread: [{ part: 'queues' as const, why: 'Jira answered 403.', reach: 'Service Desk Team' }],
    };
    const c = drawIn(<SpaceSettingsView view={owner({ move: { tracker: 'Jira', project: 'SHOP', when: 'today', report } })} />).container.querySelector('#sp-move')!;
    // One thing short of all is never 100%.
    expect(c.textContent).toContain('99% comes across');
    expect(c.textContent).toContain('2 people have no account here');
    expect(c.textContent).toContain('They hold 3 open items: Zed (3).');
    expect(c.textContent).toContain('Queues: Jira answered 403. To open it: Service Desk Team.');
    expect([...c.querySelectorAll('.mv-part li b')].map((b) => b.textContent)).toEqual(['Late work', 'Dusty']);
    expect(c.querySelector('.mv-part summary')?.textContent).toBe('Filters 0 of 1 come across');
  });
});
