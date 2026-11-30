import { describe, expect, test } from 'bun:test';
import { drain, fixtureFetch, testContext, TEST_NOW } from '../../testing.ts';
import { keptStore } from '../../kept.ts';
import { splitBatch, type Batch } from '../../batch.ts';
import type { Ticket } from '../../trackers/ticket.ts';
import { jiraMirrorConnector, JiraMirrorConfigSchema, OVERLAP_MINUTES } from './jira-mirror.ts';

const dir = `${import.meta.dir}/../../trackers/fixtures`;
const config = JiraMirrorConfigSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });

function site() {
  return fixtureFetch(dir, [
    { match: /\/search\/jql$/, file: 'jira-search.json' },
    { match: /\/comment\?startAt=1/, json: { comments: [] } },
    { match: /\/attachment\/content\/20$/, json: 'png!' },
  ]);
}

function run(kept = keptStore(), files: Uint8Array[] = []) {
  const f = site();
  const ctx = { ...testContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept, files: { put: async (body: ReadableStream<Uint8Array>) => (files.push(new Uint8Array(await new Response(body).arrayBuffer())), 'b'.repeat(64)) } };
  return { f, kept, files, batches: drain(jiraMirrorConnector.discover(ctx)) };
}

describe('jira mirror connector (VAN-3076)', () => {
  test('its first run reads every issue and sends each attachment once, naming it by hash', async () => {
    const r = run();
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls[0]!.body!).jql).toBe('project = "BCN" ORDER BY key ASC');
    expect(batch!.entities).toEqual([]);
    expect(batch!.tickets!.map((t) => t.key)).toEqual(['BCN-1', 'BCN-2']);
    expect(batch!.tickets![0]!.attachments[0]).toMatchObject({ id: '20', sha256: 'b'.repeat(64) });
    expect(r.files.map((b) => new TextDecoder().decode(b))).toEqual(['"png!"']);
    expect(r.kept.get('jira-mirror:since')).toBe(new Date(TEST_NOW).toISOString());
  });

  test('a later run reads only what Jira changed since the last, with overlap, and never sends a file twice', async () => {
    const before = new Date(Date.parse(new Date(TEST_NOW).toISOString()) - 60 * 60_000).toISOString();
    const r = run(keptStore({ 'jira-mirror:since': before, 'jira-mirror:files': { '20': 'c'.repeat(64) } }));
    const [batch] = await r.batches;
    expect(JSON.parse(r.f.calls[0]!.body!).jql).toBe(`project = "BCN" AND updated >= -${60 + OVERLAP_MINUTES}m ORDER BY key ASC`);
    expect(r.files).toEqual([]);
    expect(batch!.tickets![0]!.attachments[0]!.sha256).toBe('c'.repeat(64));
  });

  test('a batch of many tickets goes as partial slices, each under the push size', () => {
    const t = (key: string): Ticket => ({ key, url: `https://example.atlassian.net/browse/${key}`, title: key, body: 'x'.repeat(400), created: '2026-01-01T00:00:00.000Z', fields: {}, links: [], comments: [], attachments: [] });
    const batch: Batch = { source: 'jira', observed: '2026-01-01T00:00:00.000Z', entities: [], relations: [], tickets: Array.from({ length: 30 }, (_, i) => t(`BCN-${i + 1}`)) };
    const out = splitBatch(batch, 4_000);
    expect(out.length).toBeGreaterThan(2);
    expect(out.flatMap((b) => b.tickets ?? []).map((x) => x.key)).toEqual(batch.tickets!.map((x) => x.key));
    expect(out.slice(0, -1).every((b) => b.partial && Buffer.byteLength(JSON.stringify(b)) <= 4_000)).toBe(true);
  });
});
