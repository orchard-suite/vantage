import { describe, expect, test } from 'bun:test';
import { jiraMirrorConnector, type Batch, type Connector } from '@vantage/connectors';
import { world } from '../testing.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { ingestBatch } from './ingest.ts';
import { keepMirror, mirrorFields, mirrorTickets } from './mirror.ts';
import { parseMapping } from '../tracking/import-map.ts';
import { sourceById } from './repo.ts';
import { owedFillOf } from './mirror-fill.ts';
import { f, ticket } from './mirror-kit.ts';

/** A mirror kind with no priority label of its own. */
const SHOP = `title: Shop
kind:
  name: Shop
  base: work-item
views: []
`;

/** A mapping made before the mirror carried the tracker's priority: it says nothing of it but leaving it out. */
const BEFORE = `
type: Issue Type
state: Status
states:
  shop: { To Do: open, In Progress: doing, Done: done }
owner: Assignee
people: { acct-ada: ada@example.com }
labels:
  Components: { label: components }
  Issue Type: ~
  Priority: ~
`;
/** The same mapping, as every mapping that does not name the priority reads now. */
const NOW = BEFORE.replace('  Priority: ~\n', '');

/** A live mirror made before it carried priority, whose items SHOP-1 to SHOP-3 carry none. */
const before = world(async (t) => {
  const ada = await t.bearer('ada');
  const r = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop Jira' }) });
  const mirror = String(r.body['slug']);
  expect((await t.json(`/api/v1/workspaces/${mirror}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [mirror]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm1', $1, 'Jira SHOP', 'jira-mirror', $2, 'jira', 'jm-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'SHOP', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  expect((await t.json(`/api/v1/workspaces/${mirror}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: BEFORE }) })).status).toBe(200);
  // Read in full since: its items carry every label it declares.
  await t.ctx.db.query("update workspace_mirrors set read_all = false, carried = '{components}' where workspace_id = $1", [w.id]);
  const source = (await sourceById(t.ctx.db, 'jm1'))!;
  const fields = (priority: string) => ({ 'Issue Type': f('Task'), Status: f('To Do'), Priority: f(priority), Components: f('Web') });
  expect(await mirrorTickets(t.ctx, source, [ticket('SHOP-1', { fields: fields('Major') }), ticket('SHOP-2', { fields: fields('Minor') }), ticket('SHOP-3', { fields: fields('Trivial') })])).toMatchObject({ created: 3, warnings: [] });
  return { ada, mirror, workspaceId: w.id, orgId: w.org_id };
});

async function seeded() {
  const t = await before({ connectors: [jiraMirrorConnector as Connector] });
  const source = async () => (await sourceById(t.ctx.db, 'jm1'))!;
  const labelsOf = async (key: string) => (await t.ctx.db.query<{ labels: Record<string, unknown> }>('select labels from items where key = $1', [key]))[0]!.labels;
  const itemOf = async (key: string) => (await t.ctx.db.query<{ title: string; state: string; labels: Record<string, unknown> }>('select title, state, labels from items where key = $1', [key]))[0]!;
  const events = async (key: string) => (await t.ctx.db.query<{ type: string; data: Record<string, unknown> }>('select e.type, e.data from item_events e join items i on i.id = e.item_id where i.key = $1 order by e.position', [key])).map((e) => ({ type: e.type, data: e.data }));
  const labelTypes = async () => Object.fromEntries((await kindNamed(t.ctx.db, t.made.orgId, `${t.made.mirror}/shop`))!.definition.labels.map((l) => [l.name, l.type]));
  const fill = async () => owedFillOf(t.ctx, 'jm1');
  // The hub now carries the priority: the mapping's own words no longer leave it out.
  const carry = () => t.ctx.db.query('update workspace_mirrors set mapping = $2 where workspace_id = $1', [t.made.workspaceId, NOW]);
  const ingest = async (batch: Partial<Batch>) => ingestBatch(t.ctx, { source: await source(), batch: { source: 'jira', observed: new Date().toISOString(), partial: true, entities: [], relations: [], ...batch }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:jm-client' });
  return { t, source, labelsOf, itemOf, events, labelTypes, fill, carry, ingest };
}

describe("a Jira mirror carries each ticket's priority", () => {
  test("a mapping that says nothing of the priority fills a priority label with its name, as text, on a new or a changed ticket, and declares it on the kind on the next run", async () => {
    const s = await seeded();
    expect(await s.labelsOf('SHOP-1')).toEqual({ components: 'Web' });
    await s.carry();
    const fields = (priority: string) => ({ 'Issue Type': f('Task'), Status: f('To Do'), Priority: f(priority), Components: f('Web') });
    const r = await mirrorTickets(s.t.ctx, await s.source(), [ticket('SHOP-1', { fields: fields('Blocker') }), ticket('SHOP-4', { fields: fields('High') })]);
    expect(r).toMatchObject({ created: 1, changed: 1, warnings: [] });
    expect((await s.labelTypes())['priority']).toBe('text');
    expect(await s.labelsOf('SHOP-1')).toEqual({ components: 'Web', priority: 'Blocker' });
    expect(await s.labelsOf('SHOP-4')).toEqual({ components: 'Web', priority: 'High' });
    // the kind gained it while it held items that do not carry it: they are owed a fill
    expect(await s.fill()).toEqual(['Priority']);
    // a mapping that names the priority keeps its own words: no label is added beside them
    const own = `${NOW}  Priority: { label: urgency }\n`;
    await s.t.ctx.db.query('update workspace_mirrors set mapping = $2 where workspace_id = $1', [s.t.made.workspaceId, own]);
    await mirrorTickets(s.t.ctx, await s.source(), [ticket('SHOP-5', { fields: fields('Minor') })]);
    expect(await s.labelsOf('SHOP-5')).toEqual({ components: 'Web', urgency: 'Minor' });
  });

  test("a label new to a mirror whose items do not carry it is filled field-only: only that label moves, across runs, and the fill ends by itself", async () => {
    const s = await seeded();
    await s.carry();
    // a run that brought no ticket still declares it, and owes its items the fill
    expect((await keepMirror(s.t.ctx, await s.source())).declared).toEqual([`${s.t.made.mirror}/shop: priority (text)`]);
    expect(await s.fill()).toEqual(['Priority']);
    expect((await servedConfig(s.t.ctx, await s.source())) as Record<string, unknown>).toMatchObject({ fill: ['Priority'] });
    const was = { one: await s.itemOf('SHOP-1'), two: await s.itemOf('SHOP-2'), three: await s.itemOf('SHOP-3') };
    const counts = { one: (await s.events('SHOP-1')).length, two: (await s.events('SHOP-2')).length, three: (await s.events('SHOP-3')).length };

    // the first run's share: each item gets the priority alone, and nothing else the push carries moves it
    const first = await s.ingest({ filled: { fields: ['Priority'], tickets: [{ key: 'SHOP-1', fields: { Priority: f('Major') } }, { key: 'SHOP-2', fields: { Priority: f('Minor'), Status: f('Done') } }, { key: 'SHOP-9', fields: { Priority: f('High') } }] } });
    expect(first.warnings).toEqual([]);
    expect(await s.itemOf('SHOP-1')).toEqual({ ...was.one, labels: { components: 'Web', priority: 'Major' } });
    expect(await s.itemOf('SHOP-2')).toEqual({ ...was.two, labels: { components: 'Web', priority: 'Minor' } });
    expect(await s.itemOf('SHOP-3')).toEqual(was.three);
    const added = (await s.events('SHOP-1')).slice(counts.one);
    expect(added).toHaveLength(1);
    expect(added[0]!.type).toBe('mirrored');
    expect(Object.keys(added[0]!.data).sort()).toEqual(['at', 'labels', 'type']);
    expect((await s.events('SHOP-2')).length).toBe(counts.two + 1);
    // the ticket no item holds is left for the mirror's own read, and the fill is still owed
    expect((await s.t.ctx.db.query("select 1 from items where key = 'SHOP-9'")).length).toBe(0);
    expect(await s.fill()).toEqual(['Priority']);

    // the next run reads on: an item that already says it gets no event, and the run that reaches the last ticket ends the fill
    const last = await s.ingest({ filled: { fields: ['Priority'], tickets: [{ key: 'SHOP-1', fields: { Priority: f('Major') } }, { key: 'SHOP-3', fields: { Priority: f('Trivial') } }], done: true } });
    expect(last.warnings).toEqual([]);
    expect((await s.events('SHOP-1')).length).toBe(counts.one + 1);
    expect((await s.events('SHOP-3')).length).toBe(counts.three + 1);
    expect(await s.labelsOf('SHOP-3')).toEqual({ components: 'Web', priority: 'Trivial' });
    expect(await s.fill()).toEqual([]);
    expect((await servedConfig(s.t.ctx, await s.source())) as Record<string, unknown>).not.toHaveProperty('fill');
  });

  test('a kind that already declares the label while its items lack it owes the fill, whatever declared it and whether any run said so', async () => {
    const s = await seeded();
    await s.carry();
    // an earlier release declared the priority and owed nothing: the label is on the kind, and no item carries it
    expect((await keepMirror(s.t.ctx, await s.source())).declared).toEqual([`${s.t.made.mirror}/shop: priority (text)`]);
    await s.t.ctx.db.query("update workspace_mirrors set fill = '{}' where workspace_id = $1", [s.t.made.workspaceId]);
    expect((await keepMirror(s.t.ctx, await s.source())).declared).toEqual([]);
    expect(await s.t.ctx.db.query("select key from items where key like 'SHOP-%' and labels ? 'priority'")).toEqual([]);
    // the next run is asked for the priority alone
    expect((await servedConfig(s.t.ctx, await s.source())) as Record<string, unknown>).toMatchObject({ fill: ['Priority'] });
    // the run that reaches the last ticket fills every item, and the label is carried from then
    const r = await s.ingest({ filled: { fields: ['Priority'], tickets: [{ key: 'SHOP-1', fields: { Priority: f('Major') } }, { key: 'SHOP-2', fields: { Priority: f('Minor') } }, { key: 'SHOP-3', fields: { Priority: f('Trivial') } }], done: true } });
    expect(r.warnings).toEqual([]);
    expect(await s.labelsOf('SHOP-2')).toEqual({ components: 'Web', priority: 'Minor' });
    expect(await s.fill()).toEqual([]);
    expect((await servedConfig(s.t.ctx, await s.source())) as Record<string, unknown>).not.toHaveProperty('fill');
  });

  test('a mirror that knows of no carried label fills each label its kinds declare from a field, and a run that read every ticket carries them', async () => {
    const s = await seeded();
    await s.t.ctx.db.query("update workspace_mirrors set carried = '{}' where workspace_id = $1", [s.t.made.workspaceId]);
    expect(await s.fill()).toEqual(['Components']);
    const was = await s.itemOf('SHOP-1');
    // a full read sends no ticket of the fill and says it is done: the tickets it wrote carry the labels already
    const r = await s.ingest({ filled: { fields: ['Components'], tickets: [], done: true } });
    expect(r.warnings).toEqual([]);
    expect(await s.itemOf('SHOP-1')).toEqual(was);
    expect(await s.fill()).toEqual([]);
  });

  test('items mirrored before the hub kept issue types and parents gain both on runs that read no ticket whole', async () => {
    const s = await seeded();
    // SHOP-3 is a sub-task of the story SHOP-2, under the epic SHOP-1: the hub kept their links, and made no part and no type of them.
    await s.t.ctx.db.query("insert into workspace_mirror_links (workspace_id, from_ref, type, to_ref) values ($1, 'SHOP-3', 'subtask-of', 'SHOP-2'), ($1, 'SHOP-2', 'subtask-of', 'SHOP-1')", [s.t.made.workspaceId]);
    await s.t.ctx.db.query("update workspace_mirrors set standard = '{Priority}' where workspace_id = $1", [s.t.made.workspaceId]);
    const parents = async () => Object.fromEntries((await s.t.ctx.db.query<{ key: string; parent: string | null }>('select i.key, p.key as parent from items i left join items p on p.id = i.parent_id where i.workspace_id = $1', [s.t.made.workspaceId])).map((r) => [r.key, r.parent]));

    expect((await s.ingest({ tickets: [], setup: { ...SETUP, statuses: SETUP.statuses.map((x) => ({ ...x, types: ['Epic', 'Story', 'Sub-task', 'Chore'] })) } })).warnings).toEqual([]);
    expect(await parents()).toEqual({ 'SHOP-1': null, 'SHOP-2': 'SHOP-1', 'SHOP-3': 'SHOP-2' });
    expect(await s.fill()).toContain('Issue Type');

    const typed = (key: string, type: string) => ({ key, fields: { 'Issue Type': f(type) } });
    expect((await s.ingest({ filled: { fields: ['Issue Type'], tickets: [typed('SHOP-1', 'Epic'), typed('SHOP-2', 'Story')] } })).warnings).toEqual([]);
    expect((await s.ingest({ filled: { fields: ['Issue Type'], tickets: [typed('SHOP-3', 'Sub-task')], done: true } })).warnings).toEqual([]);
    expect([(await s.labelsOf('SHOP-1'))['type'], (await s.labelsOf('SHOP-2'))['type'], (await s.labelsOf('SHOP-3'))['type']]).toEqual(['Epic', 'Story', 'Sub-task']);
    expect(await s.fill()).not.toContain('Issue Type');
    // The kind offers the types its items have, never one the project only allows, and takes its own items as parts once the space is the team's.
    const kind = (await kindNamed(s.t.ctx.db, s.t.made.orgId, `${s.t.made.mirror}/shop`))!;
    expect(kind.definition.labels.find((l) => l.name === 'type')?.choices).toEqual(['Epic', 'Story', 'Sub-task']);
    expect(kind.definition.partIds).toContain(kind.id);
  });
});

/** A mirror kind its tracker's workflow drew on the base for people's work, with the labels an earlier mirror declared and no priority of its own. */
const DRAWN = `title: Desk
kind:
  name: Desk
  base: people-work
  parts: [desk]
  labels:
    - { name: opened, type: date }
    - { name: closed, type: date }
    - { name: components, type: text }
    - { name: issue_type, type: text }
views: []
`;

/** A mapping as mirrors made before the hub carried the priority keep it: the priority left out with ~, as their makers silenced an unplaced field. */
const EARLIER = `
type: Issue Type
state: Status
states:
  desk: { To Do: todo, In Progress: in-progress, Done: done }
owner: Assignee
people: { acct-ada: ada@example.com }
labels:
  Priority: ~
  Components: { label: components }
  Issue Type: { label: issue_type }
dates: { created: opened, closed: closed }
`;

/** A live Jira mirror made before the hub carried the priority: its kind on the base for people's work, its items DESK-1 and DESK-2 with no priority. */
const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const r = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Desk Jira' }) });
  const mirror = String(r.body['slug']);
  expect((await t.json(`/api/v1/workspaces/${mirror}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: DRAWN }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [mirror]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm2', $1, 'Jira DESK', 'jira-mirror', $2, 'jira-desk', 'jm2-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'DESK', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  expect((await t.json(`/api/v1/workspaces/${mirror}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'jira-desk', kind: 'desk', mapping: EARLIER }) })).status).toBe(200);
  const fields = { 'Issue Type': f('Task'), Status: f('To Do'), Components: f('Web') };
  expect(await mirrorTickets(t.ctx, (await sourceById(t.ctx.db, 'jm2'))!, [ticket('DESK-1', { fields }), ticket('DESK-2', { fields })])).toMatchObject({ created: 2, warnings: [] });
  // Made before the hub carried any standard label, and read in full since.
  await t.ctx.db.query("update workspace_mirrors set standard = '{}', read_all = false, carried = '{components,issue_type}' where workspace_id = $1", [w.id]);
  return { mirror, workspaceId: w.id, orgId: w.org_id };
});

const SETUP = { statuses: [{ id: '1', name: 'To Do', class: 'not-started' as const, types: ['Task'] }, { id: '2', name: 'In Progress', class: 'in-progress' as const, types: ['Task'] }, { id: '3', name: 'Done', class: 'done' as const, types: ['Task'] }], boards: [] };

describe('a mirror made before the hub carried the priority', () => {
  test("on the base for people's work, a run with its setup and no ticket declares the priority, owes its items the fill, and takes the stale ~ out of its mapping", async () => {
    const t = await desk({ connectors: [jiraMirrorConnector as Connector] });
    const source = (await sourceById(t.ctx.db, 'jm2'))!;
    const kind = async () => (await kindNamed(t.ctx.db, t.made.orgId, `${t.made.mirror}/desk`))!.definition;
    const row = async () => ({ ...(await t.ctx.db.query<{ mapping: string; standard: string[] }>('select mapping, standard from workspace_mirrors where workspace_id = $1', [t.made.workspaceId]))[0]!, fill: await owedFillOf(t.ctx, 'jm2') });
    // the base's priority is a choice of its own words, which the tracker's priority names do not fill
    expect((await kind()).base).toBe('people-work');
    expect((await kind()).labels.find((l) => l.name === 'priority')?.type).toBe('choice');
    // the components an earlier mirror kept as text are the choice they are in the tracker
    expect((await kind()).labels.find((l) => l.name === 'components')).toEqual({ name: 'components', type: 'choice', choices: ['Web'], several: true });
    expect(await t.ctx.db.query("select key from items where key in ('DESK-1', 'DESK-2') and labels ? 'priority'")).toEqual([]);

    const r = await ingestBatch(t.ctx, { source, batch: { source: 'jira-desk', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets: [], setup: SETUP }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:jm2-client' });
    expect(r.warnings.filter((w) => w.includes('label'))).toEqual([]);
    expect((await kind()).labels.find((l) => l.name === 'priority')?.type).toBe('text');
    const after = await row();
    expect(after.fill).toEqual(['Priority']);
    expect(after.standard).toEqual(['Priority', 'Issue Type', 'Components']);
    expect(parseMapping(after.mapping).labels).not.toHaveProperty('Priority');
    expect((await servedConfig(t.ctx, source)) as Record<string, unknown>).toMatchObject({ fill: ['Priority'] });
    expect(await mirrorFields(t.ctx.db, 'jm2')).toContain('Priority');

    // a ~ written once the mapping knew the hub carries the priority is the mapping's own word, and stays
    await t.ctx.db.query('update workspace_mirrors set mapping = $2 where workspace_id = $1', [t.made.workspaceId, EARLIER]);
    await ingestBatch(t.ctx, { source, batch: { source: 'jira-desk', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets: [], setup: SETUP }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:jm2-client' });
    expect(parseMapping((await row()).mapping).labels['Priority']).toBeNull();
    expect(await mirrorFields(t.ctx.db, 'jm2')).not.toContain('Priority');
  });
});
