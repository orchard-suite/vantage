import { expect, test } from 'bun:test';
import { drain, fixtureContext, fixtureFetch, TEST_NOW } from '../../testing.ts';
import { keptStore, type KeptStore } from '../../kept.ts';
import type { FetchLike } from '../../connector.ts';
import { BatchSchema } from '../../batch.ts';
import { FILL_PAGE } from '../../trackers/jira.ts';
import { setupRoutes } from '../../trackers/jira-setup.test.ts';
import { FILL_MOST, jiraMirrorConnector, JiraMirrorConfigSchema, type JiraMirrorConfig } from './jira-mirror.ts';

const config = JiraMirrorConfigSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });
const filling = jiraMirrorConnector.fillFields!(config, ['Priority']);
const PRIORITIES = ['Blocker', 'Major', 'Minor', 'Trivial'];
/** The project's tickets: enough that one run reads only its share, and every seventh with no priority. */
const TICKETS = FILL_MOST + 150;
const priorityOf = (n: number): string | undefined => (n % 7 === 0 ? undefined : PRIORITIES[n % PRIORITIES.length]);

interface Search {
  readonly jql: string;
  readonly fields: string[];
  readonly maxResults: number;
}

/**
 * The site: a search that asks for the priority alone answers the project's
 * tickets by key, past the key its JQL names, a page at a time; any other
 * search (the run's own read of what changed) finds nothing.
 */
function site() {
  const searches: Search[] = [];
  const rest = fixtureFetch(`${import.meta.dir}/../../trackers/fixtures`, setupRoutes());
  const fetch: FetchLike = async (input, init) => {
    const url = String(input);
    if (!url.endsWith('/search/jql')) return rest.fetch(input, init);
    const q = JSON.parse(String(init?.body)) as Search & { nextPageToken?: string };
    if (!q.nextPageToken) searches.push(q);
    if (q.fields.join() !== 'priority') return Response.json({ issues: [], isLast: true });
    const after = Number(/key > "BCN-(\d+)"/.exec(q.jql)?.[1] ?? 0);
    const from = after + Number(q.nextPageToken ?? 0);
    const keys = Array.from({ length: Math.max(0, Math.min(q.maxResults, TICKETS - from)) }, (_, i) => from + i + 1);
    const last = from + keys.length >= TICKETS;
    return Response.json({ issues: keys.map((n) => ({ key: `BCN-${n}`, fields: { priority: priorityOf(n) ? { name: priorityOf(n) } : null } })), ...(last ? { isLast: true } : { nextPageToken: String(from + keys.length - after) }) });
  };
  return { fetch, searches };
}

async function run(kept: KeptStore, read: JiraMirrorConfig = filling) {
  const s = site();
  const ctx = { ...fixtureContext(read, s.fetch, { 'https://vault.example.com/secrets/jira': 't' }), kept, files: { put: async () => 'b'.repeat(64) } };
  const [batch] = await drain(jiraMirrorConnector.discover(ctx));
  return { batch: BatchSchema.parse(batch), searches: s.searches, kept };
}

/** What a mirror that read before keeps: when it last read what changed, and no file owed. */
const READ_BEFORE = { 'jira-mirror:since': new Date(Date.parse(TEST_NOW) - 60 * 60_000).toISOString(), 'jira-mirror:files': {}, 'jira-mirror:owed': {} };
const since = (): KeptStore => keptStore(READ_BEFORE);

test("a fill reads the fields alone across every ticket, a share a run, resuming by key where the last run stopped, until a run reaches the last ticket", async () => {
  // the first run reads its share: priority alone, a full page at a time, from the first ticket
  const first = await run(since());
  const fills = first.searches.filter((s) => s.fields.join() === 'priority');
  expect(fills).toEqual([{ jql: 'project = "BCN" ORDER BY key ASC', fields: ['priority'], maxResults: FILL_PAGE }]);
  expect(first.batch.tickets).toEqual([]);
  expect(first.batch.filled!.fields).toEqual(['Priority']);
  expect(first.batch.filled!.done).toBeUndefined();
  expect(first.batch.filled!.tickets).toHaveLength(FILL_MOST);
  expect(first.batch.filled!.tickets[0]).toEqual({ key: 'BCN-1', fields: { Priority: { type: 'choice', values: ['Major'] } } });
  // a ticket with no priority is read with no value, and nothing else of any ticket comes
  expect(first.batch.filled!.tickets[6]).toEqual({ key: 'BCN-7', fields: {} });
  expect(first.batch.filled!.tickets.every((t) => Object.keys(t.fields).every((f) => f === 'Priority'))).toBe(true);
  // a copy is not complete while a field is still filling
  expect(first.batch.complete).toBeUndefined();
  expect(first.kept.get('jira-mirror:fill')).toEqual({ fields: ['Priority'], after: `BCN-${FILL_MOST}` });

  // the next run reads on from the mark, reaches the last ticket, says it is done, and lets the mark go
  const next = await run(keptStore(first.kept.entries()));
  expect(next.searches.filter((s) => s.fields.join() === 'priority').map((s) => s.jql)).toEqual([`project = "BCN" AND key > "BCN-${FILL_MOST}" ORDER BY key ASC`]);
  expect(next.batch.filled!.tickets.map((t) => t.key)).toEqual(Array.from({ length: 150 }, (_, i) => `BCN-${FILL_MOST + i + 1}`));
  expect(next.batch.filled!.done).toBe(true);
  expect(next.batch.complete).toBe(true);
  expect(next.kept.get('jira-mirror:fill')).toBeNull();
});

test('a run between nets fills too: it reads its share of the fields alone past the mark, as a net would, and nothing else of any ticket', async () => {
  const between = (kept: KeptStore) => run(kept, jiraMirrorConnector.readKeys!(filling, [], false));
  const first = await between(since());
  // nothing named, so no ticket is read whole; the fill reads priority alone from the first ticket
  expect(first.searches.map((s) => s.fields.join())).toEqual(['priority']);
  expect(first.batch.tickets).toEqual([]);
  expect(first.batch.filled!.tickets).toHaveLength(FILL_MOST);
  expect(first.batch.filled!.done).toBeUndefined();
  expect(first.kept.get('jira-mirror:fill')).toEqual({ fields: ['Priority'], after: `BCN-${FILL_MOST}` });
  // the mark of what changed stays where the last net left it
  expect(first.kept.get('jira-mirror:since')).toBe(READ_BEFORE['jira-mirror:since']);

  const next = await between(keptStore(first.kept.entries()));
  expect(next.searches.map((s) => s.jql)).toEqual([`project = "BCN" AND key > "BCN-${FILL_MOST}" ORDER BY key ASC`]);
  expect(next.batch.filled!.tickets).toHaveLength(150);
  expect(next.batch.filled!.done).toBe(true);
  expect(next.kept.get('jira-mirror:fill')).toBeNull();
});

test('a fill for other fields starts again from the first ticket, and a run that reads every ticket carries the fields already and says the fill is done', async () => {
  const moved = keptStore({ ...READ_BEFORE, 'jira-mirror:fill': { fields: ['Severity'], after: 'BCN-4000' } });
  const fresh = await run(moved);
  expect(fresh.searches.find((s) => s.fields.join() === 'priority')!.jql).toBe('project = "BCN" ORDER BY key ASC');

  const full = await run(since(), jiraMirrorConnector.readAll!(filling));
  expect(full.searches.some((s) => s.fields.join() === 'priority')).toBe(false);
  expect(full.batch).toMatchObject({ full: true, filled: { fields: ['Priority'], tickets: [], done: true } });
});
