import { describe, expect, test } from 'bun:test';
import { mergeObserved } from '@vantage/connectors';
import { putSecret } from '../secrets.ts';
import { fakeFetch, testContext } from '../testing.ts';
import { sourceById, updateObservedModel } from '../sources/repo.ts';
import { boundSources, loadStored } from './model.ts';
import { deckDataFor } from './deck-data.ts';

const DECK = `title: Status
views:
  - id: status
    kind: deck
    title: Status
    text: "## Open work\\n\\n\`\`\`table\\ndata: open\\n\`\`\`"
    data:
      open: { source: catalog, query: q_open }
      week: { source: catalog, report: weekly, set: suites }
      pods: { source: fleet, type: pod, columns: [image] }
      local: { file: data/rows.json }
`;

const QUERY = { columns: [{ id: 'title', title: 'Title' }, { id: 'state', title: 'State' }], rows: [{ values: ['Fix login', 'open'] }, { values: ['Faster search', 'open'] }], kept: 2, shown: 2, truncated: false, counts: {} };

async function setup(routes: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(routes);
  const ctx = await testContext({ fetch: fake.fetch });
  await ctx.db.query("insert into workspaces (id, org_id, kind, name, slug) values ('w1', 'default', 'team', 'W', 'w')");
  await ctx.db.query(`insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', 'w1', 'Catalog', 'catalog', 'orrery', '{"url":"https://orrery.example.com","token":"orrery-token"}', 'c1', true)`);
  await ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s2', 'default', 'w1', 'Fleet', 'fleet', 'push', '{}', 'c2', true)");
  await putSecret(ctx.db, ctx.config.SECRETS_KEY, 'default', 'orrery-token', 'tok-1');
  return { ctx, fake };
}

describe('the rows a deck reads', () => {
  test('a saved query and a report data set are read from Orrery as the source signs in, and kept', async () => {
    const { ctx, fake } = await setup([
      { match: '/v1/queries/q_open/run', json: QUERY },
      { match: '/v1/reports/weekly/editions/4', json: { content: {}, data: { suites: { columns: [{ id: 'suite', title: 'Suite' }, { id: 'failed', title: 'Failed' }], rows: [['api', 2]], total: 1, truncated: false } } } },
      { match: '/v1/reports/weekly', json: { editions: [{ number: 4 }, { number: 3 }] } },
    ]);
    const rows = await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w1' }, DECK, 'live');
    expect(rows['status/open']).toMatchObject({ columns: [{ id: 'title', title: 'Title' }, { id: 'state', title: 'State' }], rows: [['Fix login', 'open'], ['Faster search', 'open']], from: 'Catalog, query q_open' });
    expect(rows['status/week']).toMatchObject({ rows: [['api', 2]], from: 'Catalog, report weekly (suites)' });
    expect(rows['status/open']!.read).toBeDefined();
    expect(fake.calls.find((c) => c.url.includes('q_open'))!.headers['authorization']).toBe('Bearer tok-1');
    // A file beside the document is the render's to read.
    expect(rows['status/local']).toBeUndefined();
    // A save's check reads only what was kept, and never waits on Orrery.
    const before = fake.calls.length;
    const kept = await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w1' }, DECK, 'kept');
    expect(kept['status/open']!.rows).toHaveLength(2);
    expect(fake.calls.length).toBe(before);
  });

  test('a source that does not answer leaves the rows kept last time, marked stale; one never read says why it has none', async () => {
    const { ctx } = await setup([{ match: '/v1/queries/q_open/run', json: QUERY }]);
    await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w1' }, DECK, 'live');
    (ctx as { fetch: typeof fetch }).fetch = fakeFetch([{ match: '/v1/', status: 503, json: { error: 'down' } }]).fetch;
    const rows = await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w1' }, DECK, 'live');
    expect(rows['status/open']!.rows).toHaveLength(2);
    expect(rows['status/open']!.stale).toContain('503');
    expect(rows['status/week']!.error).toContain('503');
  });

  test('entities a source observed are rows of their name and facts; a data set names only a source of its own workspace', async () => {
    const { ctx } = await setup([]);
    const s = (await sourceById(ctx.db, 's2'))!;
    const batch = { source: 'fleet', observed: '2026-11-28T10:00:00.000Z', partial: false, entities: [{ id: 'b', type: 'pod', name: 'web-2', facts: { image: 'web:2', zone: 'a' } }, { id: 'a', type: 'pod', name: 'web-1', facts: { image: 'web:1' } }, { id: 'n', type: 'node', name: 'node-1', facts: {} }], relations: [] };
    await updateObservedModel(ctx.db, s, batch, (previous) => mergeObserved(previous, batch));
    const rows = await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w1' }, DECK, 'kept');
    expect(rows['status/pods']).toMatchObject({ columns: [{ id: 'name', title: 'Name' }, { id: 'image' }], rows: [['web-1', 'web:1'], ['web-2', 'web:2']], from: 'Fleet, pod' });
    const other = await deckDataFor(ctx, { orgId: 'default', workspaceId: 'w2' }, DECK, 'kept');
    expect(other['status/pods']!.error).toBe('this workspace has no source fleet');
  });

  test('a deck binds the sources its data sets read, so a run of one redraws it', () => {
    const loaded = loadStored(DECK);
    expect(boundSources(loaded.document ? [loaded.document] : [])).toEqual(['catalog', 'fleet']);
  });
});
