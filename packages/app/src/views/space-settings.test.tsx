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
const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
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
    keeping: { edit: true, keep: 20, guest: true, hubGuest: true, area: false, boards: [] },
  },
  members: {
    team: true,
    roles: ['viewer', 'author'],
    author: true,
    count: 2,
    rows: [
      { key: 'owner:ada', name: 'Ada', face: 'user', detail: 'user@example.com', how: { owner: true }, role: 'author' },
      { key: 'g1', name: 'Bo', face: 'user', detail: 'bo@example.com', how: { tree: 'Harbor team' }, role: 'viewer', pick: { who: 'bo@example.com', roles: ['viewer', 'author'] }, remove: { url: `${API}/grants/g1`, label: 'Remove', confirm: 'Remove Bo from Harbor?' } },
    ],
    deletes: { rule: 'makers', edit: true },
  },
  kinds: { add: true, list: [{ address: 'harbor/shipment', name: 'Shipment', flow: '/w/harbor/flow/shipment', items: 3 }] },
  connectors: { approval: false, cards: [{ id: 'c1', name: 'Azure', connector: 'push', line: 'push / azure', clientId: 'app-azure', counts: { entities: 4, relations: 2, bound: 1 }, pill: { tone: 'ok', text: 'Healthy' }, last: 'Last run 2 minutes ago', runs: 'Runs every 60 minutes', run: `${API}/connectors/c1/run` }] },
  publications: { approval: true, lines: [] },
  notify: { edit: true, to: 'bo@example.com', kinds: [{ kind: 'drift', words: 'A picture drifts from its source', on: true }, { kind: 'review', words: 'A review is asked', on: false }] },
  journal: { team: true, setting: 'journal', on: false, owner: true },
  authority: { layer: 'workspace:harbor', canEdit: true, rulers: ['owner'], fields: [{ label: 'Who rules', value: 'owner', from: 'set by this workspace' }], own: { rulers: ['owner'] }, audience: [{ who: 'user@example.com', role: 'owner' }] },
  access: { api: API, readOnly: { on: false, why: 'Nobody can change it while this is on.', usable: true }, archive: { why: 'Hides it from every list.', usable: true, confirm: 'Archive Harbor?' } },
  activity: [{ who: 'user@example.com', verb: 'saved a new version of', subject: 'Map', at: '2026-12-01T15:00:00.000Z', when: 'Dec 1' }],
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
  test('draws each section the model holds, in order, under the space header', () => {
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    expect(texts(c, '.st-sec h2')).toEqual(['General', 'Members', 'Work types', 'Connectors', 'Publications', 'Notifications', 'Journal', 'Authority', 'Source and access', 'Activity']);
    expect(c.querySelector('.phead h1')?.textContent).toBe('Harbor');
    expect(c.querySelector('#sp-members .n')?.textContent).toBe('2 members');
    expect(c.querySelector('#sp-members .st-td small')?.textContent).toBe('user@example.com');
    expect(c.querySelector('#sp-kinds a[href="/w/harbor/flow/new"]')).not.toBeNull();
    expect(c.querySelector('#sp-pubs .st-h p')?.textContent).toBe("Where this space's work is shared outside Vantage. An admin approves each new one.");
    expect(c.querySelector('#sp-activity time')?.getAttribute('datetime')).toBe('2026-12-01T15:00:00.000Z');
  });

  test("a member's role, an invite, and the delete rule each go through the space's API", async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    fireEvent.click(c.querySelector('[aria-label="Role for Bo"]')!);
    fireEvent.click([...c.querySelectorAll('#sp-members [role=menuitemradio]')].find((b) => b.textContent === 'Can edit')!);
    const invite = c.querySelector('#sp-members form') as HTMLFormElement;
    fireEvent.change(invite.querySelector('[name=email]')!, { target: { value: 'cy@example.com' } });
    fireEvent.submit(invite);
    fireEvent.click(c.querySelector('[aria-label="Who may delete diagrams"]')!);
    fireEvent.click([...c.querySelectorAll('#sp-members [role=menuitemradio]')].find((b) => b.textContent === 'Only the owner')!);
    await settle();
    expect(sent).toEqual([
      { url: `${API}/members`, method: 'PUT', body: { members: [{ who: 'bo@example.com', role: 'author' }] } },
      { url: `${API}/invites`, method: 'POST', body: { email: 'cy@example.com', role: 'author' } },
      { url: API, method: 'PATCH', body: { settings: { deleteDiagrams: 'owner' } } },
    ]);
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

  test('the board Boards opens saves as the space setting, and the list of boards unpins it (VAN-5034)', async () => {
    const sent = wire();
    const base = owner();
    const view = owner({ general: { ...base.general, keeping: { ...base.general.keeping, boards: [{ address: 'harbor/shipment', name: 'Shipment' }, { address: 'harbor/roadmap', name: 'Roadmap' }], board: 'harbor/roadmap' } } });
    const c = drawIn(<SpaceSettingsView view={view} />).container;
    const pick = c.querySelector('#sp-board') as HTMLSelectElement;
    expect(pick.value).toBe('harbor/roadmap');
    fireEvent.submit(pick.closest('form')!);
    fireEvent.change(pick, { target: { value: '' } });
    fireEvent.submit(pick.closest('form')!);
    await settle();
    expect(sent).toEqual([
      { url: API, method: 'PATCH', body: { settings: { board: 'harbor/roadmap' } } },
      { url: API, method: 'PATCH', body: { settings: { board: null } } },
    ]);
  });

  test('the journal turns on, and a connector runs and says it started', async () => {
    const sent = wire();
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    fireEvent.click(button(c.querySelector('#sp-journal')!, 'On'));
    fireEvent.click(button(c, 'Run now'));
    await settle();
    expect(sent).toEqual([
      { url: API, method: 'PATCH', body: { settings: { journal: 'on' } } },
      { url: `${API}/connectors/c1/run`, method: 'POST', body: undefined },
    ]);
  });

  test('the policy form previews through the policy service and shows its answer', async () => {
    const sent = wire(() => ({ message: 'Nobody gains or loses the right to rule.' }));
    const c = drawIn(<SpaceSettingsView view={owner()} />).container;
    const form = c.querySelector('.pol-form') as HTMLFormElement;
    expect((form.querySelector('[name=rulers]') as HTMLInputElement).value).toBe('owner');
    fireEvent.click(button(form, 'Preview'));
    await settle();
    expect(sent[0]?.url).toBe('/api/v1/policies/form');
    expect(sent[0]?.body).toMatchObject({ layer: 'workspace:harbor', dryRun: true, rulers: 'owner', needs: null, separate: '' });
    expect(form.querySelector('output')?.textContent).toBe('Nobody gains or loses the right to rule.');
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
    expect(d.querySelector('.ws-lock')?.textContent).toBe('Copied from Jira project SHOP. Edit it there until you switch over.');
    expect(button(d, 'Make read-only').disabled).toBe(true);
    expect(d.querySelector('#sp-access summary')?.textContent).toBe('Setup from Jira that did not copy (1)');
    answer(true);
    fireEvent.click(button(d, 'Switch over'));
    await settle();
    expect(said).toEqual(['Switch over from Jira SHOP?']);
    expect(sent[1]).toEqual({ url: `${API}/mirror`, method: 'DELETE', body: undefined });
  });
});

describe("a space's settings, for a reader", () => {
  test('shows how it is set as text, with no form and no picker', () => {
    const m = owner();
    const view = owner({
      sub: 'How this space is set. Its owner and authors change it.',
      general: { name: 'Harbor', owner: { who: 'Ada', team: true, handOver: false }, place: { ...m.general.place, edit: false, scope: 'Retail', scopes: [], kinds: [] } as Space['general']['place'], keeping: { edit: false, keep: 20, guest: false, hubGuest: true, area: false, boards: [] } },
      kinds: { add: false, list: [] },
      notify: { edit: false, to: '', kinds: [{ kind: 'drift', words: 'A picture drifts from its source', on: true }] },
      journal: { team: true, setting: 'journal', on: true, owner: false },
      authority: { ...m.authority!, canEdit: false },
      access: { api: API, readOnly: { on: false, why: 'Only its owner or a Platform admin can change this.', usable: false } },
    });
    const { members: _, ...noMembers } = view;
    const c = drawIn(<SpaceSettingsView view={noMembers} />).container;
    expect(c.querySelector('form')).toBeNull();
    expect(c.querySelector('#sp-members')).toBeNull();
    expect(texts(c, '#sp-general .st-lab small')).toEqual(['Ada. The owner and Platform admins set this space\'s rules and can hand it to someone else.', 'Retail. People who can see that area can see this space.', 'Who can see it: everyone in the organization.', 'The last 20 versions of each diagram.', 'Off in this space.']);
    expect(texts(c, '#sp-notify .st-lab small')).toEqual(['Whoever Dispatch routes them to.', 'A picture drifts from its source']);
    expect(c.querySelector('#sp-journal .pill')?.textContent).toBe('On');
    expect(c.querySelector('#sp-authority .sec-note:last-of-type')?.textContent).toBe("Its owner or an admin changes this workspace's policy.");
  });

  test('a restricted area keeps its place, its journal, and its activity', () => {
    const area: Space = {
      kind: 'space-settings',
      slug: 'harbor-area',
      name: 'Restricted',
      spaceKind: 'area',
      sub: 'Only you and your own agents see this area. A Platform admin turns it on and off.',
      general: { name: 'Restricted', owner: { who: 'Ada', team: false, handOver: false }, place: { area: true, level: 'restricted' }, keeping: { edit: true, guest: true, hubGuest: true, area: true, boards: [] } },
      journal: { team: false, setting: 'backgroundWriters', on: false, owner: true },
      activity: [],
    };
    const c = drawIn(<SpaceSettingsView view={area} />).container;
    expect(texts(c, '.st-sec h2')).toEqual(['General', 'Journal', 'Activity']);
    expect(c.querySelector('#sp-general .pill.warn')?.textContent).toBe('Restricted');
    expect(texts(c, '#sp-general .st-lab small')).toContain('Never. Nothing in a restricted area leaves you.');
    expect(c.querySelector('#sp-activity .st-note')?.textContent).toBe('Nothing has happened here yet.');
  });
});
