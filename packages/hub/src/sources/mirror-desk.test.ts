/** A Jira service desk's mirror is a request kind (VAN-3155 point 18): its types, askers, approvers, targets, queues, and customers' contact details. */
import { describe, expect, test } from 'bun:test';
import type { Ticket, TrackerSetup } from '@vantage/connectors';
import { boardViewsAt } from '../prefs/board-views.ts';
import { setWorkspaceLevel } from '../scopes/repo.ts';
import { cutMirror } from '../workspace-mirror.ts';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';
import type { FoldPlan } from './fold-plan.ts';
import { pageModel } from '../testing.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { spaceLanes, type LanedSpace } from '../tracking/lanes.ts';
import { requestTargets } from '../tracking/targets.ts';
import { f, seeded, ticket } from './mirror-kit.ts';
import { namesContact } from './mirror-contacts.ts';
import { deskTargets } from './mirror-desk.ts';
import { mirrorFields, mirrorOfWorkspace } from './mirror.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { sourceById } from './repo.ts';

const TYPES = ['Incident', 'Service Request'];
const status = (id: string, name: string, cls: 'not-started' | 'in-progress' | 'done') => ({ id, name, class: cls, types: TYPES });
const SETUP: TrackerSetup = {
  statuses: [status('1', 'Waiting for support', 'not-started'), status('2', 'Waiting for customer', 'in-progress'), status('3', 'Pending vendor', 'in-progress'), status('4', 'Resolved', 'done')],
  boards: [],
  fields: [{ id: 'customfield_1', name: 'Contact phone' }, { id: 'customfield_2', name: 'Reach them at' }],
  desk: {
    types: [{ id: '7', name: 'Report a broken till', about: 'A till that will not ring up a sale.', of: 'Incident' }, { id: '8', name: 'Get a shop login', of: 'Service Request' }],
    queues: [
      { id: '1', name: 'Open incidents', query: 'project = SHOP AND issuetype = Incident AND resolution = Unresolved ORDER BY created' },
      { id: '2', name: 'Shop logins', query: '"Request Type" = "Get a shop login (SHOP)"' },
      { id: '3', name: 'Assigned to me', query: 'assignee = currentUser()' },
      { id: '4', name: 'Late', query: '"Time to resolution" = breached()' },
    ],
    targets: [{ name: 'Time to first response', minutes: 240, tickets: 90, measures: 'answer' }, { name: 'Time to resolution', minutes: 4320, tickets: 88, measures: 'resolve', around: true, others: [1440] }, { name: 'Time to review', minutes: 480, tickets: 5 }],
  },
};
const MAPPED = `
type: Issue Type
state: Status
states: { shop: { Waiting for support: open, Resolved: done } }
owner: Assignee
people: { acct-ada: ada@example.com, acct-bob: bob@example.com }
labels:
  Priority: { label: priority, values: { High: high } }
  customfield_1: { label: contact_phone }
  customfield_2: { label: reach }
  Till: { label: till }
`;
const text = (value: string) => ({ type: 'text' as const, value });
const PHONE = '555-010-0142';

const request = (key: string, over: Partial<Ticket> = {}): Ticket => ticket(key, { reporter: { login: 'acct-ada' }, desk: { type: 'Report a broken till' }, ...over, fields: { 'Issue Type': f('Incident'), Status: f('Waiting for support'), Priority: f('High'), Till: text('Till 4'), ...over.fields } });

async function desk(level?: 'restricted') {
  const m = await seeded();
  const { db } = m.t.ctx;
  await db.query('update workspace_mirrors set mapping = $2 where workspace_id = $1', [m.workspaceId, MAPPED]);
  const source = (await sourceById(db, 'jm1'))!;
  if (level) await setWorkspaceLevel(db, source.org_id, m.workspaceId, level);
  const kind = async () => (await kindNamed(db, source.org_id, `${m.mirror}/shop`))!.definition;
  const item = async (key: string) => (await db.query<{ id: string; state: string; labels: Record<string, unknown>; asker: string | null; watchers: string[] }>('select i.id, i.state, i.labels, u.email as asker, i.watchers from items i left join users u on u.id = i.asker_id where i.ref = $1', [key]))[0]!;
  /** The item as an agent reads it, and the rows a person reads beside it. */
  const shown = async (key: string): Promise<{ text: string; rows: Record<string, unknown> }> => {
    const at = (await db.query<{ key: string }>('select key from items where ref = $1', [key]))[0]!.key;
    const { view } = await pageModel(m.t, `/w/${m.mirror}/work/${at}`, m.ada.headers, 'item');
    return { text: await (await agent(m.t, m.ada.headers)).call('vantage_read', { addresses: [at] }), rows: Object.fromEntries(view.item.side.who.flatMap((p) => (p.value.kind === 'text' ? [[p.label, p.value.text]] : []))) };
  };
  /** Every text the hub keeps of the space's items, but their contact details' own table. */
  const kept = async (): Promise<string> => JSON.stringify(await db.query('select i.labels, i.search::text as words, (select json_agg(e.data) from item_events e where e.item_id = i.id) as log, (select json_agg(b.text) from item_bodies b where b.item_id = i.id) as bodies from item_rows i where i.workspace_id = $1', [m.workspaceId])) + JSON.stringify(await db.query('select unmapped from workspace_mirrors'));
  return { ...m, db, source, kind, item, shown, kept, apply: (setup = SETUP) => applyTrackerSetup(m.t.ctx, source, setup) };
}

describe('a Jira service desk mirrors into a request kind (VAN-3155 point 18)', () => {
  test('each item type and each request type is a type, on the desk\'s own statuses, and a second run changes nothing', async () => {
    const m = await desk();
    await m.push([request('SHOP-1')]);
    const r = await m.apply();
    const def = await m.kind();
    expect(def.base).toBe('request');
    expect(def.states.map((s) => s.text)).toEqual(['Waiting for support', 'Waiting for customer', 'Pending vendor', 'Resolved']);
    expect(def.types!.map((t) => [t.name, t.title, t.nature, t.hint ?? null])).toEqual([
      ['incident', 'Incident', 'problem', null],
      ['service-request', 'Service Request', 'change', null],
      ['report-a-broken-till', 'Report a broken till', 'problem', 'A till that will not ring up a sale.'],
      ['get-a-shop-login', 'Get a shop login', 'change', null],
    ]);
    expect(r!.lines.filter((l) => l.includes('not drawn'))).toEqual([]);
    expect((await mirrorOfWorkspace(m.db, m.workspaceId))!.read_all).toBe(true);
    // The full read that follows names each request's type: its request type, else its item type.
    await m.push([request('SHOP-1'), request('SHOP-2', { desk: {} }), request('SHOP-3', { desk: { type: 'One nobody listed' }, fields: { 'Issue Type': f('Service Request') } })]);
    expect([(await m.item('SHOP-1')).labels['type'], (await m.item('SHOP-2')).labels['type'], (await m.item('SHOP-3')).labels['type']]).toEqual(['report-a-broken-till', 'incident', 'service-request']);
    await m.db.query('update workspace_mirrors set read_all = false');
    expect(await m.apply()).toMatchObject({ drawn: [], remapped: false });
    expect((await mirrorOfWorkspace(m.db, m.workspaceId))!.read_all).toBe(false);
    // A run that may not read the desk keeps the request types it knows.
    await m.apply({ ...SETUP, desk: { types: [], queues: [], targets: [], unread: [{ part: 'request types', why: 'Jira answered 403', reach: 'Service Desk Team' }] } });
    expect((await m.kind()).types!.map((t) => t.name)).toContain('get-a-shop-login');
  });

  test('a request staff file for a caller names the caller as its asker, and each names who approves it', async () => {
    const m = await desk();
    await m.push([request('SHOP-1')]);
    await m.apply();
    const caller = { email: 'cleo@example.com', name: 'Cleo' };
    await m.push([
      request('SHOP-1', { desk: { type: 'Get a shop login', caller, approvers: [{ login: 'acct-bob', name: 'Bob' }, { login: 'acct-dee', name: 'Dee' }] } }),
      // A caller the hub can hold nobody for leaves the reporter as the asker, and is nowhere among what it could not place.
      request('SHOP-2', { desk: { caller: { name: 'Walk-in Wanda' } }, comments: [{ id: '1', author: { login: 'acct-bob' }, at: '2026-01-01T02:00:00.000Z', text: 'On it.', audience: 'public' }, { id: '2', author: { login: 'acct-bob' }, at: '2026-01-01T03:00:00.000Z', text: 'It is the fuse again.', audience: 'team' }] }),
    ]);
    const one = await m.item('SHOP-1');
    expect(one).toMatchObject({ asker: 'cleo@example.com', labels: { approvers: 'bob@example.com, Dee' } });
    expect(one.watchers).toHaveLength(1);
    expect((await m.item('SHOP-2')).asker).toBe('ada@example.com');
    expect(await m.kept()).not.toContain('Wanda');
    expect((await m.db.query<{ a: string }>("select data ->> 'audience' as a from item_events where type = 'noted' order by position")).map((r) => r.a)).toEqual(['public', 'team']);
    // The mapping has the last word: ~ keeps the reporter.
    await m.db.query("update workspace_mirrors set mapping = mapping || E'\\nasker: ~\\n'");
    await m.push([request('SHOP-1', { desk: { caller } })]);
    expect((await m.item('SHOP-1')).asker).toBe('ada@example.com');
  });

  test('the times it promises are each lane\'s targets in working hours, an owner\'s own stands, and they time a request by the tracker\'s clock', async () => {
    const m = await desk();
    await m.push([request('SHOP-1')]);
    const lanes = async () => spaceLanes((await m.db.query<LanedSpace>('select kind, settings from workspaces where id = $1', [m.workspaceId]))[0]);
    const r = await m.apply();
    // Three days round the clock are three working days of eight hours.
    expect((await lanes()).map((l) => [l.name, l.targets])).toEqual([['Team', { answer: 4, resolve: 24 }], ['Managers', { answer: 4, resolve: 24 }], ['Outside', { answer: 4, resolve: 24 }]]);
    expect(r!.outcome.desk!.targets.map((t) => t.answer)).toEqual(['comes across', 'comes across in part', 'no answer yet']);
    const own = (await lanes()).map((l) => (l.name === 'Outside' ? { ...l, targets: { answer: 2, resolve: 24 } } : l));
    await m.db.query("update workspaces set settings = jsonb_set(settings, '{lanes}', $2::jsonb) where id = $1", [m.workspaceId, JSON.stringify(own)]);
    await m.apply({ ...SETUP, desk: { ...SETUP.desk!, targets: [{ name: 'Time to first response', minutes: 60, tickets: 9, measures: 'answer' }] } });
    expect((await lanes()).map((l) => l.targets)).toEqual([{ answer: 1 }, { answer: 1 }, { answer: 2 }]);
    // Opened on a Monday at nine and answered an hour later in the tracker, whenever the hub read it.
    await m.push([request('SHOP-5', { created: '2026-01-05T15:00:00.000Z', resolved: '2026-01-05T17:00:00.000Z', fields: { Status: f('Resolved') }, comments: [{ id: '9', author: { login: 'acct-bob' }, at: '2026-01-05T15:30:00.000Z', text: 'Try it now.', audience: 'public' }] })]);
    const five = await m.item('SHOP-5');
    const t = (await requestTargets(m.db, m.source.org_id, [five.id])).get(five.id)!;
    expect(t.targets.map((x) => [x.what, x.state, x.ended])).toEqual([['answer', 'met', Date.parse('2026-01-05T15:30:00.000Z')]]);
  });

  test('its queues are saved views of the desk, each with its filter or with what it could not take', async () => {
    const m = await desk();
    await m.push([request('SHOP-1')]);
    const r = await m.apply();
    const views = boardViewsAt((await m.db.query<{ settings: Record<string, unknown> }>('select settings from workspaces where id = $1', [m.workspaceId]))[0]!.settings, `${m.mirror}/shop`);
    expect(views.map((v) => [v.name, v.query ?? null])).toEqual([
      ['Open incidents', '(label: type=incident or label: type=report-a-broken-till) state: open'],
      ['Shop logins', 'label: type=get-a-shop-login'],
      ['Assigned to me', 'owner: me'],
      ['Late', null],
    ]);
    expect(views[0]?.columns?.map((c) => c.name)).toEqual(['To do', 'In progress', 'Done']);
    expect(views[3]?.note).toStartWith("This view shows every item, as the queue's Jira filter did not come across");
    expect(r!.outcome.desk!.queues.map((q) => q.answer)).toEqual(['comes across', 'comes across', 'comes across', 'comes across in part']);
  });

  const CONTACT = { fields: { customfield_1: text(PHONE), customfield_2: text('wanda@example.com') }, desk: { caller: { name: 'Walk-in Wanda' } }, history: [{ id: 'h1', by: { login: 'acct-ada' }, at: '2026-01-01T01:00:00.000Z', changes: [{ field: 'Contact phone', to: PHONE }] }] };

  test('a restricted space keeps a customer\'s contact details beside the item and never as a label; one it lowers drops them', async () => {
    const m = await desk('restricted');
    await m.push([request('SHOP-1', CONTACT)]);
    await m.apply();
    await m.push([request('SHOP-1', CONTACT)]);
    expect((await m.item('SHOP-1')).labels).toEqual({ priority: 'high', type: 'incident', till: 'Till 4' });
    const { text: read, rows } = await m.shown('SHOP-1');
    expect(rows).toMatchObject({ Caller: 'Walk-in Wanda', 'Contact phone': PHONE, 'Reach them at': 'wanda@example.com' });
    expect(read).toContain(`contact:\n  Caller: Walk-in Wanda\n  Contact phone: ${PHONE}\n  Reach them at: wanda@example.com\n`);
    for (const said of [PHONE, 'wanda@example.com', 'Wanda']) expect(await m.kept()).not.toContain(said);
    // The log says that one changed, and not what it says.
    await m.push([request('SHOP-1', { ...CONTACT, fields: { ...CONTACT.fields, customfield_1: text('555-010-0199') }, updated: '2026-01-04T00:00:00.000Z' })]);
    expect((await m.db.query<{ d: { contacts?: string[] } }>("select data as d from item_events where type = 'mirrored' order by position desc limit 1"))[0]!.d.contacts).toEqual(['Contact phone']);
    expect(await mirrorFields(m.db, 'jm1')).toContain('customfield_1');
    await setWorkspaceLevel(m.db, m.source.org_id, m.workspaceId, null);
    expect(await m.db.query('select * from item_contacts')).toEqual([]);
    expect(await mirrorFields(m.db, 'jm1')).not.toContain('customfield_1');
  });

  test('a mirror that wrote them as labels before is swept: its items, their history, and its kinds, and an open space keeps none', async () => {
    const m = await desk();
    // As it was before the hub knew the project is a desk.
    const { desk: _, ...plain } = request('SHOP-1', CONTACT);
    await m.push([plain, { ...plain, key: 'SHOP-2', url: 'https://example.atlassian.net/browse/SHOP-2' }]);
    expect((await m.item('SHOP-1')).labels).toMatchObject({ contact_phone: PHONE });
    const r = await m.apply();
    expect((await m.kind()).labels.map((l) => l.name)).not.toContain('contact_phone');
    expect((await m.kind()).labels.map((l) => l.name)).toContain('till');
    expect(await m.kept()).not.toContain(PHONE);
    expect(r!.lines.find((l) => l.startsWith('contact details:'))).toContain('only a restricted space holds');
    // A field of another name is one once most of what it holds is a way to reach someone.
    await m.push(['SHOP-1', 'SHOP-2', 'SHOP-3'].map((k) => request(k, CONTACT)));
    await m.apply();
    expect((await m.kind()).labels.map((l) => l.name)).not.toContain('reach');
    for (const said of [PHONE, 'wanda@example.com', 'Wanda']) expect(await m.kept()).not.toContain(said);
    expect(await m.db.query('select * from item_contacts')).toEqual([]);
    expect(r!.outcome.contacts.held).toBe(false);
  });

  test('its door opens to the organization at the cutover, not while the tracker still takes its requests', async () => {
    const m = await desk();
    await m.push([request('SHOP-1')]);
    await m.apply();
    expect(await m.db.query('select 1 from filers where workspace_id = $1', [m.workspaceId])).toEqual([]);
    const ada = (await workspaceById(m.db, m.workspaceId))!.owner_user_id!;
    await m.db.query('update workspaces set sister_id = null where id = $1', [m.workspaceId]);
    await cutMirror(m.t.ctx, { userId: ada, orgId: m.source.org_id, subject: 'ada', teamIds: [], surface: 'api', via: 'none' }, m.mirror);
    expect(await m.db.query('select subject_kind from filers where workspace_id = $1', [m.workspaceId])).toEqual([{ subject_kind: 'org' }]);
  });

  test('one that moves into a space with a desk of its own joins it: every value, stage, asker, and way in comes along (VAN-3209)', async () => {
    const m = await desk();
    const DESK = `title: Requests\nkind:\n  name: Requests\n  base: request\n  labels:\n    - { name: priority, type: choice, choices: [urgent] }\n    - { name: till, type: number }\nviews: []\n`;
    expect((await m.t.json(`/api/v1/workspaces/${m.native}/documents`, { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ yaml: DESK }) })).status).toBe(201);
    await m.push([request('SHOP-1'), request('SHOP-2', { fields: { Status: f('Resolved') } })]);
    await m.apply();
    await m.push([request('SHOP-1'), request('SHOP-2', { fields: { Status: f('Resolved') } })]);
    const { plan } = (await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror/cutover`, { headers: m.ada.headers })).body as unknown as { plan: FoldPlan };
    expect(plan.merges).toMatchObject([{ from: 'shop-jira/shop', into: 'shop/requests', items: 2, states: [{ from: 'resolved', to: 'resolved', items: 1 }, { from: 'waiting-for-support', to: 'new', items: 1 }], renamed: [{ from: 'till', to: 'shop_jira_till' }] }]);
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'DELETE', headers: m.ada.headers })).status).toBe(202);
    await createWorker(m.t.ctx).drain();
    // Its text till had no place in a number, so it is a field of its own; a priority the desk lacked is one it has now.
    const labels = { type: 'report-a-broken-till', priority: 'high', shop_jira_till: 'Till 4' };
    expect(await m.item('SHOP-1')).toMatchObject({ state: 'new', labels, asker: 'ada@example.com' });
    expect(await m.item('SHOP-2')).toMatchObject({ state: 'resolved', labels });
    const one = (await kindNamed(m.db, m.source.org_id, 'shop/requests'))!;
    expect(one.definition.labels.find((l) => l.name === 'priority')?.choices).toEqual(expect.arrayContaining(['urgent', 'high', 'medium', 'low']));
    expect(await m.db.query("select k.address, count(*)::int as n from item_rows i join item_kinds k on k.id = i.kind_id where i.ref like 'SHOP-%' group by 1")).toEqual([{ address: 'shop/requests', n: 2 }]);
    // The form people had for it is the team's own now, and its queues are views there.
    expect((await m.t.app.request('/request/shop-jira', { headers: { ...m.ada.headers, accept: 'text/html' } })).status).toBe(200);
    expect(boardViewsAt((await workspaceById(m.db, one.workspace_id))!.settings, 'shop/requests').map((v) => v.name)).toEqual(expect.arrayContaining(['Open incidents', 'Shop logins']));
  });

  test('a contact field is told by its name, and a machine\'s address is none', () => {
    expect(['Contact phone', 'Email', 'customer_email', 'Caller name', 'E-mail Address', 'Phone (office)', 'Mailing address'].filter((n) => !namesContact(n))).toEqual([]);
    expect(['IP address', 'Email template', 'Customer', 'Phone model', 'Till', 'MAC Address'].filter(namesContact)).toEqual([]);
  });

  test('a goal that runs day and night is as many working days, and the clock most tickets carry is the promise', () => {
    expect(deskTargets([{ name: 'A response', minutes: 960, tickets: 3, measures: 'answer', around: true }, { name: 'B response', minutes: 90, tickets: 9, measures: 'answer' }], 8).promised).toEqual({ answer: 1.5 });
    expect(deskTargets([{ name: 'Reply', minutes: 960, tickets: 3, measures: 'answer', around: true }], 8).promised).toEqual({ answer: 8 });
  });
});
