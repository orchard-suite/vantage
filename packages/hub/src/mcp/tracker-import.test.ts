/**
 * The laptop's import end to end: the bridge's reader reads a recorded
 * YouTrack instance with a token from a file, and sends its batches to a
 * real hub through the import verb.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importFromTracker, type ImportHub } from '../../../mcp/src/tracker-import.ts';
import type { FetchLike } from '@vantage/connectors';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';

const recorded = JSON.parse(readFileSync(join(import.meta.dir, '../../../connectors/src/trackers/fixtures/youtrack.json'), 'utf8')) as Record<string, unknown>;

/** The recorded instance, pages of two put together: the bridge asks for a hundred at a time. */
const tracker: FetchLike = async (input) => {
  const u = new URL(String(input));
  if (!u.searchParams.has('$top')) return new Response(String(recorded[u.pathname]));
  if (u.searchParams.get('$skip') !== '0') return Response.json([]);
  return Response.json(Object.entries(recorded).filter(([k]) => k.startsWith(`${u.pathname}?`)).flatMap(([, v]) => v as unknown[]));
};

const SW = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Beacon roadmap
kind: { prefix: PLAN, name: Beacon roadmap, base: roadmap-item, parts: [SW] }
views: []
`;

/** Ada's Shop work and Beacon roadmap kinds, and the YouTrack source the import reads into. */
const beacon = world(async (t) => {
  const me = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [SW, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [ws.slug]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id) values ('yt1', $1, 'YouTrack', 'youtrack', $2, 'youtrack', 'yt-client')", [w.org_id, w.id]);
  return {};
});

async function seeded() {
  const t = await beacon();
  const me = await t.bearer('ada');
  const calls: string[] = [];
  const hub: ImportHub = {
    importBatch: async (body) => {
      const r = await t.json('/api/v1/items/import', { method: 'PUT', headers: me.headers, body: JSON.stringify(body) });
      calls.push(`${body['phase']}${body['dryRun'] ? ' dry' : ''}`);
      if (r.status !== 200) throw new Error(JSON.stringify(r.body));
      return r.body;
    },
    attach: async (item, name, contentType, body, key) => {
      const res = await t.app.request(`/api/v1/items/${item}/files?name=${name}`, { method: 'POST', headers: { ...me.headers, 'content-type': contentType, 'idempotency-key': key }, body, duplex: 'half' } as RequestInit);
      expect(res.status).toBeLessThan(300);
    },
  };
  const dir = mkdtempSync(join(tmpdir(), 'vantage-import-'));
  writeFileSync(join(dir, 'youtrack.token'), 'test-token\n');
  const args = { reader: 'youtrack', kind: 'SW', source: { url: 'https://tracker.example.com', project: 'BCN' }, tokenFile: join(dir, 'youtrack.token'), mapping: join(dir, 'beacon.yaml') };
  return { t, p: me.principal, hub, calls, dir, args };
}

describe('the bridge imports a tracker from a laptop', () => {
  test('a first dry run writes a starter mapping from every value it found; filled in, the real run makes the items, links, and files, and a second dry run has nothing to create', async () => {
    const s = await seeded();
    const first = await importFromTracker(s.hub, s.args, { fetch: tracker });
    expect(first.text).toContain('wrote a starter mapping to');
    const starter = readFileSync(s.args.mapping, 'utf8');
    expect(starter).toContain('type: "Type"');
    expect(starter).toContain('"Epic": ada/shop-work');
    expect(starter).toContain('"In Progress": ""');
    expect(starter).toContain('"Done": ~  # resolved in the tracker');
    expect(starter).toContain('"Priority": ~');
    writeFileSync(s.args.mapping, `connector: youtrack
type: Type
kinds: { Epic: PLAN }
state: State
states:
  SW: { Done: done, Rollout: review }
  PLAN: { In Progress: planned }
owner: Assignee
people: { ada: ada@example.com, bob: ~ }
labels: { Priority: ~, Estimation: ~, Spent time: ~, Due Date: { label: due }, Domain: ~, Story points: ~, Start Date: ~ }
`);
    const dry = await importFromTracker(s.hub, s.args, { fetch: tracker });
    expect(dry.text).toContain('dry run, nothing written from YouTrack https://tracker.example.com project BCN: 3 tickets, 3 to create, 0 already here');
    expect(dry.text).toContain('by kind: ada/shop-work 2, ada/beacon-roadmap 1');
    expect(s.calls.every((c) => c === 'items dry')).toBe(true);
    const real = await importFromTracker(s.hub, { ...s.args, dryRun: false }, { fetch: tracker });
    expect(real.isError).toBeUndefined();
    expect(real.text).toContain('imported from YouTrack https://tracker.example.com project BCN: 3 tickets, 3 created');
    expect(real.text).toContain('notes 2, files 1 (1 sent)');
    const form = await findItem(s.t.ctx, s.p, 'SW:BCN-2');
    expect(form.item.files).toBe(1);
    expect(form.item.links.some((l) => l.rel === 'part-of')).toBe(true);
    expect((await findItem(s.t.ctx, s.p, 'SW:BCN-3')).item.links.some((l) => l.rel === 'part-of')).toBe(false);
    const again = await importFromTracker(s.hub, s.args, { fetch: tracker });
    expect(again.text).toContain('3 tickets, 0 to create, 3 already here');
    const twice = await importFromTracker(s.hub, { ...s.args, dryRun: false }, { fetch: tracker });
    expect(twice.text).toContain('0 created, 3 already here');
    expect(twice.text).toContain('files 0 (0 sent)');
  });

  test('a state mapped to ~ leaves its closed tickets in the tracker, even when another batch links to them', async () => {
    const s = await seeded();
    writeFileSync(s.args.mapping, `connector: youtrack
type: Type
kinds: { Epic: PLAN }
state: State
states:
  SW: { Done: ~, Rollout: review }
  PLAN: { In Progress: planned }
owner: Assignee
people: { ada: ada@example.com, bob: ~ }
labels: { Priority: ~, Estimation: ~, Spent time: ~, Due Date: { label: due }, Domain: ~, Story points: ~, Start Date: ~ }
`);
    const dry = await importFromTracker(s.hub, s.args, { fetch: tracker, batch: 1 });
    expect(dry.text).toContain('3 tickets, 2 to create, 0 already here (matched by ref), 1 left out');
    expect(dry.text).toContain('left out by state: ada/shop-work Done 1');
    const real = await importFromTracker(s.hub, { ...s.args, dryRun: false }, { fetch: tracker, batch: 1 });
    expect(real.text).toContain('2 created');
    await expect(findItem(s.t.ctx, s.p, 'SW:BCN-2')).rejects.toThrow();
    const epic = await findItem(s.t.ctx, s.p, 'PLAN:BCN-1');
    expect(epic.item.links).toContainEqual({ rel: 'relates', target: 'ticket:yt1:BCN-2' });
    const again = await importFromTracker(s.hub, s.args, { fetch: tracker, batch: 1 });
    expect(again.text).toContain('3 tickets, 0 to create, 2 already here (matched by ref), 1 left out');
  });

  test("a jira starter lists the project's custom fields that hold values, each as ~, and a filled mapping reads exactly the custom fields it names", async () => {
    const s = await seeded();
    const fixtures = join(import.meta.dir, '../../../connectors/src/trackers/fixtures');
    const site = JSON.parse(readFileSync(join(fixtures, 'jira-fields.json'), 'utf8')) as unknown[];
    const search = JSON.parse(readFileSync(join(fixtures, 'jira-search.json'), 'utf8')) as { issues: { fields: Record<string, unknown> }[] };
    search.issues[0]!.fields = { ...search.issues[0]!.fields, customfield_10042: '4417', customfield_10050: { value: 'Beacon Rewards' }, customfield_10090: null };
    const asked: string[][] = [];
    const jira: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/rest/api/3/field')) return Response.json(site);
      if (url.endsWith('/search/jql')) {
        asked.push((JSON.parse(String(init?.body)) as { fields: string[] }).fields.filter((x) => x.startsWith('customfield_')));
        return Response.json(search);
      }
      return Response.json({ comments: [] });
    };
    writeFileSync(join(s.dir, 'jira.token'), 'test-token\n');
    const args = { reader: 'jira', kind: 'SW', source: { url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com' }, tokenFile: join(s.dir, 'jira.token'), mapping: join(s.dir, 'jira.yaml') };
    const first = await importFromTracker(s.hub, args, { fetch: jira });
    expect(first.text).toContain('wrote a starter mapping to');
    expect(asked[0]!.length).toBe(10);
    const starter = readFileSync(args.mapping, 'utf8');
    expect(starter).toContain('"Project Number": ~');
    expect(starter).toContain('"Client Program": ~');
    expect(starter).not.toContain('"Empty"');
    expect(starter).not.toContain('"Story Points"');
    writeFileSync(args.mapping, starter.replace(/^connector: .*$/m, 'connector: youtrack').replace('"Project Number": ~', '"Project Number": { label: project_number }'));
    await importFromTracker(s.hub, args, { fetch: jira });
    expect(asked.at(-1)).toEqual(['customfield_10042']);
  });
});
