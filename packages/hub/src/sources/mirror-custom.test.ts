import { describe, expect, test } from 'bun:test';
import { jiraMirrorConnector, type Connector } from '@vantage/connectors';
import { kindNamed } from '../tracking/kinds.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { ingestBatch } from './ingest.ts';
import { sourceById } from './repo.ts';
import { f, MAPPING, seeded, ticket, type Mirrored } from './mirror-kit.ts';

/** The shop mapping with Jira custom fields placed: a short text, a select, a multi-select, a number, a date, a user, and a select mapped to choices. */
const MAPPED = `${MAPPING}  Project Number: { label: project_number }
  Client Program: { label: client_program }
  Regions: { label: regions }
  Story Points: { label: points }
  Launch: { label: launch }
  Reviewer: { label: reviewer }
  Client Tier: { label: tier, values: { Gold: gold, Silver: silver } }
`;

const FIELDS = {
  'Issue Type': f('Task'),
  Status: f('To Do'),
  Priority: f('High'),
  'Project Number': { type: 'text' as const, value: '4417, 4418' },
  'Client Program': f('Beacon Rewards'),
  Regions: { type: 'choice' as const, values: ['North', 'West'] },
  'Story Points': { type: 'number' as const, value: 5 },
  Launch: { type: 'date' as const, date: '2026-04-01' },
  Reviewer: { type: 'people' as const, people: [{ login: 'acct-bob', name: 'Bob' }, { login: 'acct-zed', name: 'Zed' }] },
  'Client Tier': f('Gold'),
};

const put = (s: Mirrored, mapping: string) => s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping }) });
const orgOf = async (s: Mirrored): Promise<string> => (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id;
const labelTypes = async (s: Mirrored) => Object.fromEntries((await kindNamed(s.t.ctx.db, await orgOf(s), 'shop-jira/shop'))!.definition.labels.map((l) => [l.name, l.type]));
const labelsOf = async (s: Mirrored, key: string) => (await s.t.ctx.db.query<{ labels: Record<string, unknown> }>('select labels from items where key = $1', [key]))[0]!.labels;

describe('a mirror carries the custom fields its mapping names', () => {
  test("its connector is asked to read every field the mapping names, and putting it declares only the labels whose type the mapping says", async () => {
    const s = await seeded({ connectors: [jiraMirrorConnector as Connector] });
    const r = await put(s, MAPPED);
    expect(r.status).toBe(200);
    expect(r.body['readAll']).toBe(true);
    expect(r.body['declared']).toEqual(['shop-jira/shop: tier (choice)']);
    const config = (await servedConfig(s.t.ctx, (await sourceById(s.t.ctx.db, 'jm1'))!)) as Record<string, unknown>;
    expect(config).toMatchObject({ project: 'SHOP', readAll: true });
    expect(config['fields']).toEqual(['Issue Type', 'Status', 'Assignee', 'Priority', 'Project Number', 'Client Program', 'Regions', 'Story Points', 'Launch', 'Reviewer', 'Client Tier', 'Components']);
  });

  test("the first values Jira sends declare each custom label by what it holds, and every item gets them, people mapped as an owner is", async () => {
    const s = await seeded();
    expect((await put(s, MAPPED)).status).toBe(200);
    const r = await s.push([ticket('SHOP-1', { fields: FIELDS }), ticket('SHOP-2', { fields: { ...FIELDS, 'Project Number': { type: 'text', value: '5120' }, Reviewer: { type: 'people', people: [{ login: 'acct-zed' }] } } })]);
    expect(r).toMatchObject({ created: 2, warnings: [] });
    expect(r.unmapped['people']).toEqual({ 'acct-zed': 2 });
    expect(await labelTypes(s)).toMatchObject({ project_number: 'text', client_program: 'text', regions: 'text', points: 'number', launch: 'date', reviewer: 'text', tier: 'choice' });
    expect(await labelsOf(s, 'SHOP-1')).toEqual({ priority: 'high', type: 'Task', project_number: '4417, 4418', client_program: 'Beacon Rewards', regions: 'North, West', points: 5, launch: '2026-04-01', reviewer: 'bob@example.com', tier: 'gold' });
    expect(await labelsOf(s, 'SHOP-2')).not.toHaveProperty('reviewer');
    const found = (await s.t.json(`/api/v1/items?query=${encodeURIComponent('label: project_number=4418')}`, { headers: s.ada.headers })).body['rows'] as { key: string }[];
    expect(found.map((x) => x.key)).toEqual(['SHOP-1']);
    // Declared once: a later batch declares nothing more and writes as before.
    expect(await s.push([ticket('SHOP-3', { fields: FIELDS })])).toMatchObject({ created: 1, warnings: [] });
  });

  test("a field the run could not read is a warning on the run, and the tickets are still written", async () => {
    const s = await seeded();
    expect((await put(s, MAPPED)).status).toBe(200);
    const source = (await sourceById(s.t.ctx.db, 'jm1'))!;
    const warning = 'the mapping names Jira field Client Tier: the site has no such field';
    const r = await ingestBatch(s.t.ctx, { source, batch: { source: 'jira', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets: [ticket('SHOP-1', { fields: FIELDS })], warnings: [warning] }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'connector-client:jm-client' });
    expect(r.warnings).toContain(warning);
    expect(await labelsOf(s, 'SHOP-1')).toMatchObject({ project_number: '4417, 4418' });
  });
});
