import { describe, expect, test } from 'bun:test';
import { batchItemKey, closedTicketItem, droppedTicketItem, EndedSchema, unreadableTicketItem, youtrackConnector, type ClosedProof, type Connector, type Ended } from '@vantage/connectors';
import { world } from '../testing.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { sourceById } from '../sources/repo.ts';
import { findItem } from './access.ts';
import { link, move, put } from './write.ts';
import { queue } from './queue.ts';
import { readProof } from './worked.ts';
import { reworkSource } from './rework-passes.ts';
import { allDropped } from './request-work.ts';
import { itemFacts } from '../desk/explain-write.ts';
import { append, HUB } from './store.ts';
import { linksOf } from './read.ts';
import { relatedOf } from './related.ts';
import { namedTickets, ticketState } from './tickets.ts';
import { read as readText } from '../text/read.ts';
import { replaceScopes } from '../scopes/repo.ts';

const SW = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
views: []
`;

const REQ = `title: Shop requests
kind: { prefix: REQ, name: Shop requests, base: request }
views: []
`;

const base = world(async (t) => {
  const me = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [SW, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [ws.slug]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('yt1', $1, 'YouTrack', 'youtrack', $2, 'youtrack', 'yt-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://tracker.example.com', token: 'YT_TOKEN' })]);
  return { me, w, ws };
}, { connectors: [youtrackConnector as Connector] });

async function seeded() {
  const t = await base();
  const { me, w, ws } = t.made;
  let run = 0;
  // One connector run: the tickets it reports open, those it reports it cannot read, those it reports dropped, and those it reports closed with their proof, keyed as a run stores them.
  const read = async (open: Record<string, string>, unreadable: readonly string[] = [], dropped: readonly string[] = [], closed: Record<string, ClosedProof> = {}) => {
    await t.ctx.db.query("delete from observed_items where source_id = 'yt1'");
    for (const [key, status] of Object.entries(open)) await t.ctx.db.query("insert into observed_items (source_id, key, data, observed) values ('yt1', $1, $2, $3)", [`youtrack:${key}@ticket=${key}`, JSON.stringify({ id: key, status }), new Date().toISOString()]);
    for (const item of [...unreadable.map((key) => unreadableTicketItem(key, undefined, '404')), ...dropped.map((key) => droppedTicketItem(key, 'A second price feed', 'https://tracker.example.com/' + key, 'Declined')), ...Object.entries(closed).map(([key, proof]) => closedTicketItem(key, 'Cards live in the vault', 'https://tracker.example.com/' + key, proof))]) {
      await t.ctx.db.query("insert into observed_items (source_id, key, data, observed) values ('yt1', $1, $2, $3)", [batchItemKey('youtrack', item), JSON.stringify(item), new Date().toISOString()]);
    }
    run++;
    await t.ctx.db.query("insert into source_runs (id, org_id, source_id, trigger, status, started_at, finished_at) values ($1, $2, 'yt1', 'push', 'ok', now(), now() + interval '1 second')", [`run${run}`, w.org_id]);
    return reworkSource(t.ctx, w.org_id, 'yt1');
  };
  const queued = async () => (await queue(t.ctx, me.principal)).cards.map((c) => c.key);
  return { t, p: me.principal, ws, read, queued };
}

describe('an item that waits on another item', () => {
  test('leaves the queue until the item it waits on is done or parked', async () => {
    const s = await seeded();
    for (const [i, title] of ['Store cards in the vault', 'Charge stored cards'].entries()) await put(s.t.ctx, s.p, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
    await link(s.t.ctx, s.p, 'ADA-2', { rel: 'waits-on', target: 'ADA-1' }, 'l1');
    expect(await s.queued()).toEqual(['ADA-1']);
    await move(s.t.ctx, s.p, 'ADA-1', { to: 'dropped', note: 'Not needed.' }, 'm1');
    expect(await s.queued()).toEqual(['ADA-2']);
  });
});

describe('a ticket in another tracker can hold an item or prove it', () => {
  test('an item that waits on a ticket leaves the queue until a read since the link says the ticket closed', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Store cards in the vault', owner: 'me', delegate: true }, 'p1');
    expect(await s.queued()).toEqual(['ADA-1']);
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:youtrack#CMT-7' }, 'l1');
    // Named and not read yet: the hub does not know it closed, so the item still waits.
    expect(await s.queued()).toEqual([]);
    expect((await ticketState(s.t.ctx.db, (await findItem(s.t.ctx, s.p, 'ADA-1')).item.id, 'waits-on', 'ticket:yt1:CMT-7')).state).toBe('unread');
    await s.read({ 'CMT-7': 'In Progress' });
    expect(await s.queued()).toEqual([]);
    await s.read({});
    expect(await s.queued()).toEqual(['ADA-1']);
    expect(await linksOf(s.t.ctx, await findItem(s.t.ctx, s.p, 'ADA-1'))).toEqual([`waits-on: ticket:${s.ws.slug}/youtrack#CMT-7`]);
  });

  test('a ticket the connector cannot read holds its wait, is named on the card and in the program, and a resolved one still reads closed', async () => {
    const s = await seeded();
    await replaceScopes(s.t.ctx.db, s.p.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Store cards in the vault', owner: 'me', delegate: true, scope: 'payments' }, 'p1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:youtrack#CMT-7' }, 'l1');
    const id = (await findItem(s.t.ctx, s.p, 'ADA-1')).item.id;
    await s.read({}, ['CMT-7']);
    expect((await ticketState(s.t.ctx.db, id, 'waits-on', 'ticket:yt1:CMT-7')).state).toBe('unreadable');
    expect(await s.queued()).toEqual([]);
    expect((await readText(s.t.ctx, s.p, ['ADA-1'])).text).toContain('unreadable:\n  - waits on CMT-7, which the connector cannot read');
    expect((await readText(s.t.ctx, s.p, ['program/payments#waits'])).text).toContain('waits on CMT-7, which the connector cannot read');
    // Resolved in the tracker, the connector leaves it out: the wait is met.
    await s.read({});
    expect((await ticketState(s.t.ctx.db, id, 'waits-on', 'ticket:yt1:CMT-7')).state).toBe('closed');
    expect(await s.queued()).toEqual(['ADA-1']);
    expect((await readText(s.t.ctx, s.p, ['ADA-1'])).text).not.toContain('cannot read');
  });

  test('a proof ticket puts a roadmap item under way while it is open and ships it once it closes', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Cards live in the vault' }, 'p1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'proof', target: 'ticket:youtrack#CMT-7' }, 'l1');
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item.state).toBe('planned');
    expect(await s.read({ 'CMT-7': 'New' })).toEqual(['ADA-1']);
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item.state).toBe('building');
    expect(await s.read({})).toEqual(['ADA-1']);
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item.state).toBe('shipped');
  });

  test('a ticket another hub proved with every line met meets the code lines here and grades it proven; a (live) line stays for proof here', async () => {
    const s = await seeded();
    const body = 'Cards move to the vault.\n\n## Done when\n- Every saved card is kept in the vault.\n- (live) The shop reads a card from the vault.\n';
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Cards live in the vault', body }, 'p1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'proof', target: 'ticket:youtrack#CMT-7' }, 'l1');
    // A ticket closed with no proof it names is closed on the tracker's word, and meets no line.
    await s.read({});
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item).toMatchObject({ class: 'done', grade: 'attested' });
    const lines = async () => (await readText(s.t.ctx, s.p, ['ADA-1#criteria'])).text;
    expect(await lines()).toContain('0 of 2 met');
    await s.read({}, [], [], { 'CMT-7': { grade: 'proven', met: 2, of: 2 } });
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item.grade).toBe('proven');
    expect(await lines()).toContain('1. [x] Every saved card is kept in the vault.; check CMT-7 (2 of 2) proven on its hub, every line met');
    expect(await lines()).toContain('2. [ ] (live)');
    // Proven there with a line open there is not the same proof: the line it met opens again.
    await s.read({}, [], [], { 'CMT-7': { grade: 'proven', met: 1, of: 2 } });
    expect(await lines()).toContain('1. [ ] Every saved card');
  });

  test('a ticket the tracker dropped proves nothing and holds no wait, so a request whose work it was asks its owner', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'Store cards in the vault', owner: 'me', delegate: true }, 'p1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:youtrack#CMT-7' }, 'l1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'proof', target: 'ticket:youtrack#CMT-7' }, 'l2');
    const found = await findItem(s.t.ctx, s.p, 'ADA-1');
    await s.read({}, [], ['CMT-7']);
    expect((await ticketState(s.t.ctx.db, found.item.id, 'proof', 'ticket:yt1:CMT-7')).state).toBe('dropped');
    const proof = await readProof(s.t.ctx.db, (await findItem(s.t.ctx, s.p, 'ADA-1')).item);
    expect(proof.items.map((i) => [i.key, i.class])).toEqual([['CMT-7', 'parked']]);
    expect(allDropped(proof)).toBe(true);
    expect(await s.queued()).toEqual(['ADA-1']);
  });

  test('the question on a request whose work was dropped says why and what took its place, there or here, follows the facts, and goes once work is open again', async () => {
    const s = await seeded();
    const { t, p } = s;
    expect((await t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: t.made.me.headers, body: JSON.stringify({ yaml: REQ }) })).status).toBe(201);
    await put(t.ctx, p, { kind: 'REQ', title: 'Read a second price feed', owner: 'me' }, 'p1');
    await link(t.ctx, p, 'ADA-1', { rel: 'proof', target: 'ticket:youtrack#CMT-7' }, 'l1');
    const item = async (key = 'ADA-1') => (await findItem(t.ctx, p, key)).item;
    const was = await item();
    await t.ctx.db.transaction((tx) => append(tx, { orgId: was.orgId, itemId: was.id, before: was, data: { type: 'moved', from: was.state, to: 'accepted', class: 'in-progress' }, actor: HUB, key: undefined, answer: '', named: () => [] }));
    const tell = async (ended?: Ended) => {
      await t.ctx.db.query("delete from observed_items where source_id = 'yt1'");
      const x = droppedTicketItem('CMT-7', 'A second price feed', 'https://tracker.example.com/CMT-7', 'Declined', ended);
      await t.ctx.db.query("insert into observed_items (source_id, key, data, observed) values ('yt1', $1, $2, now())", [batchItemKey('youtrack', x), JSON.stringify(x)]);
      await reworkSource(t.ctx, was.orgId, 'yt1');
    };
    // A tracker that says only that it dropped it: the question names it, and offers to start again.
    await tell();
    const [first] = (await item()).questions;
    expect(first!.text).toContain('[CMT-7 (A second price feed)](https://tracker.example.com/CMT-7). Dropped.');
    expect(first!.choices!.map((c) => c.label)).toEqual(['Start the work again', 'Decline it', 'Resolve it']);
    // Once it says why and what took its place, the same question says so, and a second read changes nothing.
    const ended: Ended = { state: 'Declined', on: '2026-12-14', why: 'Two feeds would disagree.', next: [{ key: 'CMT-9', title: 'One feed reads sale prices', url: 'https://tracker.example.com/CMT-9', class: 'not-started' }] };
    await tell(ended);
    const [second] = (await item()).questions;
    expect(second!.id).toBe(first!.id);
    expect(second!.text).toContain('Declined on Dec 14: "Two feeds would disagree." Work that carries it on: [CMT-9 (One feed reads sale prices)](https://tracker.example.com/CMT-9), not started yet.');
    expect(second!.choices![0]!.label).toBe('Wait for the new work');
    const { position } = await item();
    await tell(ended);
    expect((await item()).position).toBe(position);
    // Explain reads the same ending.
    const facts = (await itemFacts(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'))).join('\n');
    expect(facts).toContain('A second price feed (ticket:');
    expect(facts).toContain('It ended as Declined on 2026-12-14. Why: Two feeds would disagree. Work that carries it on: One feed reads sale prices (not started yet).');

    // Work kept here ends the same way: its reason, and what came from it, are read from its own events.
    await put(t.ctx, p, { kind: 'SW', title: 'Read both feeds' }, 'p2');
    await link(t.ctx, p, 'ADA-2', { rel: 'came-from', target: 'ADA-1' }, 'l2');
    // Work is open again, so there is nothing to ask.
    await reworkSource(t.ctx, was.orgId, 'yt1');
    expect((await item()).questions).toEqual([]);
    await move(t.ctx, p, 'ADA-2', { to: 'dropped', note: 'The till reads one feed.' }, 'm1');
    await put(t.ctx, p, { kind: 'SW', title: 'Read one feed twice' }, 'p3');
    await link(t.ctx, p, 'ADA-3', { rel: 'came-from', target: 'ADA-2' }, 'l3');
    const there = await t.json('/api/v1/items/ADA-2/ended', { headers: t.made.me.headers });
    expect(there.body).toMatchObject({ ended: { state: 'Dropped', why: 'The till reads one feed.', next: [{ key: 'ADA-3', title: 'Read one feed twice', class: 'not-started' }] } });
    expect(EndedSchema.safeParse(there.body['ended']).success).toBe(true);
    expect((await t.json('/api/v1/items/ADA-3/ended', { headers: t.made.me.headers })).body).toEqual({ ended: null });
    expect((await itemFacts(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'))).join('\n')).toContain('Why: The till reads one feed. Work that carries it on: Read one feed twice (not started yet).');
  });

  test('the connector is handed only the tickets items come from, wait on, or are proven by, and an item shows each as its tracker last read it', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'One' }, 'p1');
    await put(s.t.ctx, s.p, { kind: 'PLAN', title: 'Two' }, 'p2');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:youtrack#CMT-7' }, 'l1');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'relates', target: 'ticket:youtrack#CMT-8' }, 'l2');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'proof', target: `ticket:${s.ws.slug}/youtrack#CMT-9` }, 'l3');
    await link(s.t.ctx, s.p, 'ADA-1', { rel: 'came-from', target: 'ticket:youtrack#CMT-6' }, 'l4');
    expect(await namedTickets(s.t.ctx.db, 'yt1')).toEqual(['CMT-6', 'CMT-7', 'CMT-9']);
    expect(await servedConfig(s.t.ctx, (await sourceById(s.t.ctx.db, 'yt1'))!)).toEqual({ url: 'https://tracker.example.com', token: 'YT_TOKEN', tickets: ['CMT-6', 'CMT-7', 'CMT-9'] });
    // The ask an item answers shows by its title, its page there, and where it stands there, so a reader here knows whose ask it is.
    await s.t.ctx.db.query("insert into observed_items (source_id, key, data, observed) values ('yt1', 'youtrack:CMT-6@ticket=CMT-6', $1, now())", [JSON.stringify({ id: 'CMT-6', title: 'CMT-6 Save a card for next time', url: 'https://tracker.example.com/CMT-6', status: 'Accepted' })]);
    const came = (await relatedOf(s.t.ctx, s.p, await findItem(s.t.ctx, s.p, 'ADA-1'), 10)).links.find((g) => g.label === 'Came from')!.targets;
    expect(came).toEqual([{ text: `ticket:${s.ws.slug}/youtrack#CMT-6`, title: 'Save a card for next time', url: 'https://tracker.example.com/CMT-6', state: { text: 'Accepted', cls: 'in-progress' } }]);
  });

  test('a ticket names a connector the space has, and is never a parent or a milestone', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.p, { kind: 'SW', title: 'One' }, 'p1');
    expect(await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:jira#OPS-1' }, 'l1').catch((e: Error) => e.message)).toContain('has no connector jira');
    expect(await link(s.t.ctx, s.p, 'ADA-1', { rel: 'part-of', target: 'ticket:youtrack#CMT-1' }, 'l2').catch((e: Error) => e.message)).toContain('a part-of link names an item of the hub');
    expect(await link(s.t.ctx, s.p, 'ADA-1', { rel: 'waits-on', target: 'ticket:CMT-1' }, 'l3').catch((e: Error) => e.message)).toContain('a ticket is ticket:<connector>#<key>');
  });
});
