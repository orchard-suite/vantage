import { describe, expect, test } from 'bun:test';
import { jiraMirrorConnector, type Batch, type Connector } from '@vantage/connectors';
import { world } from '../testing.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { ingestBatch } from './ingest.ts';
import { keepMirrorLabels, mirrorTickets } from './mirror.ts';
import { sourceById } from './repo.ts';
import { f, ticket } from './mirror-kit.ts';

/** A mirror kind with no priority label of its own. */
const SHOP = `title: Shop
kind:
  name: Shop
  base: work-item
  parts: [shop]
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
  await t.ctx.db.query('update workspace_mirrors set read_all = false where workspace_id = $1', [w.id]);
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
  const fill = async () => (await t.ctx.db.query<{ fill: string[] }>('select fill from workspace_mirrors where workspace_id = $1', [t.made.workspaceId]))[0]!.fill;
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
    expect(await keepMirrorLabels(s.t.ctx, await s.source())).toEqual([`${s.t.made.mirror}/shop: priority (text)`]);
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
});
