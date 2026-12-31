import { expect, test } from 'bun:test';
import type { FetchLike } from '../../connector.ts';
import { runConnector } from '../../run.ts';
import { fixtureContext } from '../../testing.ts';
import { closedProof, type Ended } from '../../tickets.ts';
import { vantageHubConnector, VantageHubConfigSchema } from './vantage-hub.ts';

const recorded = (await Bun.file(`${import.meta.dir}/fixtures/items.json`).json()) as Record<string, unknown>;

function hub(version: string, ended?: Ended) {
  const calls: string[] = [];
  const fetch: FetchLike = async (input, init) => {
    const u = new URL(String(input));
    calls.push(u.pathname);
    if (u.pathname === '/healthz') return Response.json({ ok: true, version });
    if ((init?.headers as Record<string, string>)['authorization'] !== 'Bearer hub-token') return Response.json({ error: 'sign in' }, { status: 401 });
    // A hub older than this read answers it as no such item.
    if (u.pathname.endsWith('/ended')) return ended ? Response.json({ ended }) : Response.json({ error: 'not found' }, { status: 404 });
    return Response.json({ items: u.searchParams.get('keys')!.split(',').map((key) => recorded[key] ?? { key, error: `no item ${key} that you may see` }) });
  };
  return { fetch, calls };
}

const KEYS = ['HOME-1', 'HOME-2', 'HOME-3', 'HOME-4', 'HOME-5', 'HOME-404'];
const config = (running?: string) => vantageHubConnector.readTickets!(VantageHubConfigSchema.parse({ url: 'https://home.example.com/', token: 'HUB_TOKEN', repository: 'github.com/example/shop', ...(running ? { running } : {}) }), KEYS);

test('work done on another hub closes a ticket only once the release running here carries it, with how it was proven there, and dropped work never closes one', async () => {
  const h = hub('7.36.2');
  const ctx = fixtureContext(config('https://work.example.com/healthz'), h.fetch, { HUB_TOKEN: 'hub-token' });
  const { batch } = await runConnector(vantageHubConnector, ctx, 'vantage-hub');
  expect(h.calls).toEqual(['/healthz', '/api/v1/items', '/api/v1/items/HOME-5/ended']);
  expect(batch.items).toEqual([
    { id: 'HOME-1', kind: 'issue', title: 'HOME-1 Cache the price list', url: 'https://home.example.com/w/home/work/HOME-1', status: 'Building', target: { fact: 'ticket', value: 'HOME-1' } },
    { id: 'HOME-2', kind: 'issue', title: 'HOME-2 Show the sale price', url: 'https://home.example.com/w/home/work/HOME-2', status: 'Done, proven, 2 of 2 lines met', target: { fact: 'ticket-closed', value: 'HOME-2' } },
    { id: 'HOME-3', kind: 'issue', title: 'HOME-3 Strike the list price', url: 'https://home.example.com/w/home/work/HOME-3', status: 'Shipped in v7.37.0, not yet running here (7.36.2)', target: { fact: 'ticket', value: 'HOME-3' } },
    { id: 'HOME-4', kind: 'issue', title: 'HOME-4 Answer the pricing question', url: 'https://home.example.com/w/home/work/HOME-4', status: 'Done, attested', target: { fact: 'ticket-closed', value: 'HOME-4' } },
    { id: 'HOME-5', kind: 'issue', title: 'HOME-5 A second price feed', url: 'https://home.example.com/w/home/work/HOME-5', status: 'Dropped: Dropped', target: { fact: 'ticket-dropped', value: 'HOME-5' } },
    { id: 'HOME-404', kind: 'issue', title: 'HOME-404 cannot be read', status: 'unreadable: 404', target: { fact: 'ticket-unreadable', value: 'HOME-404' } },
  ]);
  expect(closedProof(batch.items![1]!.status)).toEqual({ grade: 'proven', met: 2, of: 2 });
  expect(ctx.log.records.find((r) => r.message === 'vantage-hub tickets read')?.fields).toEqual({ tickets: 6, open: 1, closed: 2, waiting: 1, dropped: 1, unreadable: 1 });
  // Once the release running here carries it, it closes, with a line of its own still open there; with no release to wait on, done is closed.
  const later = hub('7.37.1');
  const { batch: next } = await runConnector(vantageHubConnector, fixtureContext(config('https://work.example.com/healthz'), later.fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect((next.items ?? []).map((i) => `${i.id} ${i.target && 'fact' in i.target ? i.target.fact : ''}`)).toEqual(['HOME-1 ticket', 'HOME-2 ticket-closed', 'HOME-3 ticket-closed', 'HOME-4 ticket-closed', 'HOME-5 ticket-dropped', 'HOME-404 ticket-unreadable']);
  expect(closedProof(next.items![2]!.status)).toEqual({ grade: 'proven', met: 1, of: 2 });
  // A hub that says how it ended there brings the reason and what took its place.
  const ended: Ended = { state: 'Declined', on: '2026-12-14', why: 'One feed is enough.', next: [{ key: 'HOME-9', title: 'One feed reads sale prices', class: 'not-started' }] };
  const { batch: told } = await runConnector(vantageHubConnector, fixtureContext(config(), hub('7.37.1', ended).fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(told.items!.find((i) => i.id === 'HOME-5')?.ended).toEqual(ended);
  const { batch: bare } = await runConnector(vantageHubConnector, fixtureContext(config(), hub('0.0.1').fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect((bare.items ?? []).filter((i) => i.status?.startsWith('Done')).map((i) => i.id)).toEqual(['HOME-2', 'HOME-3', 'HOME-4']);
});

test("a hub whose organization shares no scores brings no job in and fails nothing; one that shares brings each job's grade", async () => {
  const job = { template: 'triage', version: 3, runs: 10, changes: 20, undone: 2, reworked: 4, declined: 1, overturned: 0, graded: 2, grade: 0.75, by: { version: {}, model: {}, guidance: {} }, installs: { live: 2, installed: 0, removed: 0, changed: 0, switched: 0 } };
  const at = (shares: boolean): FetchLike => async () => (shares ? Response.json({ product: 'vantage', release: '7.150.0', days: 30, jobs: [job] }) : Response.json({ error: 'shares no scores' }, { status: 404 }));
  const cfg = VantageHubConfigSchema.parse({ url: 'https://home.example.com', token: 'HUB_TOKEN', scores: true });
  const { batch: none } = await runConnector(vantageHubConnector, fixtureContext(cfg, at(false), { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(none.entities).toEqual([]);
  const { batch } = await runConnector(vantageHubConnector, fixtureContext(cfg, at(true), { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(batch.entities.map((e) => [e.id, e.facts?.grade, e.facts?.undone])).toEqual([['job:triage', 0.75, 0.1]]);
});

test('many tickets take few requests, so a firewall in front of the other hub never bans this one as a crawler, and each card stays with its ticket', async () => {
  const h = hub('7.37.1');
  const many = [...Array.from({ length: 24 }, (_, i) => `GONE-${i}`), 'HOME-2'];
  const cfg = vantageHubConnector.readTickets!(VantageHubConfigSchema.parse({ url: 'https://home.example.com', token: 'HUB_TOKEN' }), many);
  const { batch } = await runConnector(vantageHubConnector, fixtureContext(cfg, h.fetch, { HUB_TOKEN: 'hub-token' }), 'vantage-hub');
  expect(h.calls).toHaveLength(3);
  expect(batch.items!.map((i) => i.id)).toEqual(many);
  expect(batch.items!.at(-1)!.title).toBe('HOME-2 Show the sale price');
});
