import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { testUser, world } from '../testing.ts';
import { findItem, findReadable } from './access.ts';
import { rebuild } from './store.ts';
import { logOf, publicActors, publicNotes, readerOfPublic, publicView } from './public-view.ts';
import { UNKNOWN_READERS } from './import-desk.ts';
import { linksOf, notes } from './read.ts';
import { link, move } from './write.ts';
import { importTickets, plannedLinks, type TicketImport } from './import-tickets.ts';
import { parseMapping } from './import-map.ts';
import { replaceScopes } from '../scopes/repo.ts';

const SW = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  labels:
    - { name: priority, type: choice, choices: [high, medium, low] }
    - { name: opened, type: date }
    - { name: closed, type: date }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
views: []
`;

const DESK = `title: Shop requests
kind: { prefix: ASK, name: Shop requests, base: request }
views: []
`;

const MAPPING = `
connector: youtrack
type: Type
kinds: { Epic: PLAN, Task: SW, Bug: SW }
state: State
states:
  SW: { New: open, In Progress: doing, Done: done }
  PLAN: { New: planned, In Progress: planned, Done: reported }
owner: Assignee
people: { ada: ada@example.com, bob: bob@example.com }
labels:
  Priority: { label: priority, values: { Critical: high, Major: high, Normal: medium } }
  Estimation: { label: size, sizes: { small: 4h, medium: 2d, large: 2w } }
dates: { created: opened, closed: closed }
`;

const f = (v: string) => ({ type: 'choice' as const, values: [v] });
const who = (login: string) => ({ type: 'people' as const, people: [{ login }] });
const base = (key: string): Pick<Ticket, 'key' | 'url' | 'body' | 'created' | 'comments' | 'attachments'> => ({ key, url: `https://tracker.example.com/issue/${key}`, body: '', created: '2026-01-01T00:00:00.000Z', comments: [], attachments: [] });

const TICKETS: Ticket[] = [
  { ...base('BCN-1'), title: 'Beacon checkout', fields: { Type: f('Epic'), State: f('In Progress'), Assignee: who('ada'), Priority: f('Major') }, links: [{ type: 'parent-for', key: 'BCN-2' }] },
  {
    ...base('BCN-2'),
    title: 'Card form',
    body: 'The card form.\n\n![](form.png)',
    resolved: '2026-02-01T00:00:00.000Z',
    formerKeys: ['CMT-3'],
    fields: { Type: f('Task'), State: f('Done'), Assignee: who('bob'), Priority: f('Normal'), Estimation: { type: 'period', minutes: 960 } },
    links: [{ type: 'subtask-of', key: 'BCN-1' }, { type: 'depends-on', key: 'CMT-7' }, { type: 'relates', key: 'BCN-3' }],
    comments: [
      { id: '4-1', author: { login: 'ada', name: 'Ada Example' }, at: '2026-01-03T00:00:00.000Z', text: 'Looks good.' },
      { id: '4-2', author: { login: 'cy', name: 'Cy' }, at: '2026-01-04T00:00:00.000Z', text: 'Shipped it.' },
    ],
    attachments: [{ id: '5-1', name: 'form.png', url: 'https://tracker.example.com/api/files/5-1' }],
  },
  { ...base('BCN-3'), title: 'Retry charges a card twice', fields: { Type: f('Bug'), State: f('Rollout'), Priority: f('Critical') }, links: [{ type: 'subtask-of', key: 'CMT-9' }, { type: 'relates', key: 'BCN-2' }] },
];

const tracker = world(async (t) => {
  const me = await t.bearer('ada');
  await testUser(t.ctx, 'bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [SW, PLAN, DESK]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [ws.slug]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id) values ('yt1', $1, 'YouTrack', 'youtrack', $2, 'youtrack', 'yt-client')", [w.org_id, w.id]);
  return { me, ws };
});

async function seeded() {
  const t = await tracker();
  const { me, ws } = t.made;
  const run = (over: Partial<TicketImport>) => importTickets(t.ctx, me.principal, { kind: 'SW', from: 'YouTrack https://tracker.example.com project BCN', mapping: parseMapping(MAPPING), tickets: TICKETS, phase: 'items', dryRun: true, ...over });
  return { t, p: me.principal, ws, run };
}

const itemCount = async (s: Awaited<ReturnType<typeof seeded>>): Promise<number> => Number((await s.t.ctx.db.query<{ n: number }>('select count(*)::int as n from items'))[0]!.n);

describe('work comes in from another tracker once, item by item', () => {
  test('a dry run answers the counts by kind, state, and owner and every value it cannot place, writes nothing, and needs the author role', async () => {
    const s = await seeded();
    const a = await s.run({});
    expect(a.counts).toMatchObject({ tickets: 3, create: 2, kept: 0, kinds: { 'ada/platform-roadmap': 1, 'ada/shop-work': 1 }, states: { 'ada/platform-roadmap planned': 1, 'ada/shop-work done': 1 }, owners: { 'ada@example.com': 1, 'bob@example.com': 1 }, notes: 2, files: 1 });
    expect(a.counts.links).toEqual({ 'part-of': 1, 'waits-on ticket': 1, relates: 1, 'came-from ticket': 2 });
    expect(a.unmapped).toEqual({ 'state ada/shop-work': { Rollout: 1 }, 'Platform roadmap label opened': { '2026-01-01': 1 }, 'people (pending until they sign in)': { cy: 1 } });
    expect(await itemCount(s)).toBe(0);
    expect(await s.run({ dryRun: false }).catch((e: Error) => e.message)).toContain('must place state ada/shop-work first');
    expect(await itemCount(s)).toBe(0);
    // A roadmap item comes in reported, as the guide says; only its proof ships it.
    const epic = { ...TICKETS[0]!, fields: { ...TICKETS[0]!.fields, State: f('Done') } };
    expect((await s.run({ tickets: [epic] })).counts.states).toEqual({ 'ada/platform-roadmap reported': 1 });
    expect(Object.keys((await s.run({ tickets: [epic], mapping: parseMapping(MAPPING.replace('Done: reported', 'Done: shipped')) })).unmapped).join()).toContain('state');
    const stranger = await s.t.bearer('stranger');
    expect(await importTickets(s.t.ctx, stranger.principal, { kind: 'SW', from: 'YouTrack', mapping: parseMapping(MAPPING), tickets: TICKETS, phase: 'items', dryRun: true }).catch((e: Error) => e.message)).toMatch(/author role|no kind|kinds/);
  });

  test('the real run makes each item with its ref, state, owner, labels, body, notes, and links, and a second run makes nothing twice', async () => {
    const s = await seeded();
    const mapping = parseMapping(`${MAPPING.replace('Done: done }', 'Done: done, Rollout: review }')}`);
    const dry = await s.run({ mapping });
    const real = await s.run({ mapping, dryRun: false });
    expect(real.counts).toEqual(dry.counts);
    // What an import writes is the import's, whoever ran it (VAN-3102).
    expect(await s.t.ctx.db.query<{ actor_kind: string }>('select distinct actor_kind from item_events')).toEqual([{ actor_kind: 'import' }]);
    expect(real.items.map((i) => [i.ticket, i.item])).toEqual([['BCN-1', 'ADA-1'], ['BCN-2', 'ADA-2'], ['BCN-3', 'ADA-3']]);
    const card = (await findItem(s.t.ctx, s.p, 'SW:BCN-2')).item;
    expect(card).toMatchObject({ key: 'ADA-2', ref: 'BCN-2', state: 'done', labels: { priority: 'medium', size: 'M', opened: '2026-01-01', closed: '2026-02-01' } });
    const bob = (await s.t.ctx.db.query<{ id: string }>("select id from users where email = 'bob@example.com'"))[0]!.id;
    expect(card.owner).toEqual({ kind: 'user', id: bob });
    const body = (await s.t.ctx.db.query<{ text: string }>('select text from item_bodies where id = $1', [card.bodyId]))[0]!.text;
    expect(body).toBe('The card form.\n\n![](form.png)\n\n---\nCame from [BCN-2](https://tracker.example.com/issue/BCN-2) in YouTrack https://tracker.example.com project BCN, opened 2026-01-01, closed 2026-02-01. It was CMT-3 before it moved.\n');
    const found = await findItem(s.t.ctx, s.p, 'ADA-2');
    const said = (await notes(s.t.ctx, found)).lines.reverse();
    expect(said[0]).toMatch(/^### .* ada@example.com \(note \d+\)\n\nLooks good\.$/);
    expect(said[1]).toMatch(/^### .* Cy \(note \d+\)\n\nShipped it\.$/);
    expect(await linksOf(s.t.ctx, found)).toEqual(['came-from: ticket:' + s.ws.slug + '/youtrack#BCN-2']);
    const created = (await s.t.ctx.db.query<{ data: { imported: unknown } }>("select data from item_events where item_id = $1 and type = 'created'", [card.id]))[0]!.data;
    expect(created.imported).toEqual({ ticket: 'BCN-2', url: 'https://tracker.example.com/issue/BCN-2', opened: '2026-01-01T00:00:00.000Z', closed: '2026-02-01T00:00:00.000Z' });
    // 3038: the item keeps the tracker's dates: done when the ticket closed, begun when it opened; one not started has begun never.
    expect([card.stateSince, card.began, card.attested]).toEqual(['2026-02-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', null]);
    // Filed the day it opened there, never the day it was copied, and the rows from before that rule are mended to it.
    const filed = async (): Promise<string> => new Date((await s.t.ctx.db.query<{ created_at: Date }>('select created_at from item_rows where id = $1', [card.id]))[0]!.created_at).toISOString();
    expect(await filed()).toBe('2026-01-01T00:00:00.000Z');
    await s.t.ctx.db.query('update item_rows set created_at = now()');
    await s.t.ctx.db.exec(await Bun.file(new URL('../../migrations/0417_opened_day.sql', import.meta.url)).text());
    expect(await filed()).toBe('2026-01-01T00:00:00.000Z');
    const epic = (await findItem(s.t.ctx, s.p, 'ADA-1')).item;
    expect([epic.state, epic.stateSince, epic.began]).toEqual(['planned', '2026-01-01T00:00:00.000Z', null]);
    const { folded, stored } = await rebuild(s.t.ctx.db, card.id);
    expect(folded).toEqual(stored!);

    // Links come in once every item is there: subtasks become parts, a parent that stays becomes a link back, never a parent.
    const linked = await s.run({ mapping, dryRun: false, phase: 'links' });
    expect(linked.linked).toBe(4);
    const links = async (key: string) => linksOf(s.t.ctx, await findItem(s.t.ctx, s.p, key));
    expect((await links('ADA-2')).sort()).toEqual(['came-from: ticket:' + s.ws.slug + '/youtrack#BCN-2', 'part-of: ADA-1', 'relates: ADA-3', 'waits-on: ticket:' + s.ws.slug + '/youtrack#CMT-7'].sort());
    expect((await links('ADA-3')).sort()).toEqual(['came-from: ticket:' + s.ws.slug + '/youtrack#BCN-3', 'relates: ticket:' + s.ws.slug + '/youtrack#CMT-9'].sort());
    expect((await findItem(s.t.ctx, s.p, 'ADA-3')).item.links.some((l) => l.rel === 'part-of')).toBe(false);
    // The epic's only part is done, so its proof moves it, by the hub.
    expect((await findItem(s.t.ctx, s.p, 'ADA-1')).item.state).toBe('shipped');
    expect(plannedLinks(TICKETS[2]!, new Set(['BCN-2', 'BCN-3']))).toEqual([{ rel: 'relates', key: 'CMT-9', ticket: true }]);

    // Running it again makes nothing twice: a second dry run answers nothing to create, and a second real run writes nothing.
    const events = Number((await s.t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_events'))[0]!.n);
    const again = await s.run({ mapping });
    expect(again.counts).toMatchObject({ tickets: 3, create: 0, kept: 3 });
    expect(again.items.find((i) => i.ticket === 'BCN-2')).toEqual({ ticket: 'BCN-2', item: 'ADA-2', files: [] });
    await s.run({ mapping, dryRun: false });
    expect((await s.run({ mapping, dryRun: false, phase: 'links' })).linked).toBe(0);
    expect(await itemCount(s)).toBe(3);
    expect(Number((await s.t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_events'))[0]!.n)).toBe(events);
    // A ticket that moved and came in under its old key is the same item.
    const moved = await s.run({ mapping, tickets: [{ ...TICKETS[1]!, key: 'BCN-20', formerKeys: ['BCN-2'] }] });
    expect(moved.counts).toMatchObject({ create: 0, kept: 1 });
  });

  test('a state mapped to ~ leaves its tickets out: counted by state, no item, and a link to one links back to the ticket, run after run', async () => {
    const s = await seeded();
    const mapping = parseMapping(MAPPING.replace('Done: done }', 'Done: ~, Rollout: review }'));
    const dry = await s.run({ mapping });
    expect(dry.counts).toMatchObject({ tickets: 3, create: 2, kept: 0, left: { 'ada/shop-work Done': 1 }, kinds: { 'ada/platform-roadmap': 1, 'ada/shop-work': 1 } });
    expect(dry.leftOut).toEqual(['BCN-2']);
    expect(dry.counts.links).toEqual({ 'relates ticket': 3, 'came-from ticket': 2 });
    // Nothing on a ticket left out is asked to be mapped: its commenter is no gap.
    expect(dry.unmapped['people']).toBeUndefined();
    const real = await s.run({ mapping, dryRun: false });
    expect(real.counts).toEqual(dry.counts);
    expect(real.items.map((i) => [i.ticket, i.item])).toEqual([['BCN-1', 'ADA-1'], ['BCN-3', 'ADA-2']]);
    await s.run({ mapping, dryRun: false, phase: 'links' });
    const links = (await linksOf(s.t.ctx, await findItem(s.t.ctx, s.p, 'ADA-2'))).sort();
    expect(links).toContain('relates: ticket:' + s.ws.slug + '/youtrack#BCN-2');
    expect((await linksOf(s.t.ctx, await findItem(s.t.ctx, s.p, 'ADA-1')))).toContain('relates: ticket:' + s.ws.slug + '/youtrack#BCN-2');
    const again = await s.run({ mapping });
    expect(again.counts).toMatchObject({ create: 0, kept: 2, left: { 'ada/shop-work Done': 1 } });
    await s.run({ mapping, dryRun: false });
    expect(await itemCount(s)).toBe(2);
  });

  test('defaults place a ticket with no owner and no scope; a default that names nothing must be mapped first', async () => {
    const s = await seeded();
    await replaceScopes(s.t.ctx.db, s.p.orgId, 'hub', [{ id: 'payments', name: 'payments', kind: 'team', steward: 'bob@example.com', facets: [], profile: {}, topics: {} }, { id: 'ledger', name: 'ledger', kind: 'team', facets: [], profile: {}, topics: {} }]);
    const base = MAPPING.replace('Done: done }', 'Done: done, Rollout: review }').replace('dates:', 'labels_:').replace(/labels:\n/, 'labels:\n  Domain: { scope: { Payments: payments, Ledger: ledger } }\n').replace('labels_:', 'dates:');
    const tickets = TICKETS.map((t) => (t.key === 'BCN-2' ? { ...t, fields: { ...t.fields, Domain: f('Payments') } } : t));
    const both = parseMapping(`${base}defaults: { owner: ada@example.com, scope: ledger }\n`);
    const dry = await s.run({ mapping: both, tickets });
    expect(dry.counts.owners).toEqual({ 'ada@example.com': 2, 'bob@example.com': 1 });
    await s.run({ mapping: both, tickets, dryRun: false });
    const ada = (await s.t.ctx.db.query<{ id: string }>("select id from users where email = 'ada@example.com'"))[0]!.id;
    const bug = (await findItem(s.t.ctx, s.p, 'SW:BCN-3')).item;
    expect([bug.scope, bug.owner]).toEqual(['ledger', { kind: 'user', id: ada }]);
    expect((await findItem(s.t.ctx, s.p, 'SW:BCN-2')).item.scope).toBe('payments');

    // With a default scope and no default owner, the ticket takes that scope's steward.
    const s2 = await seeded();
    await replaceScopes(s2.t.ctx.db, s2.p.orgId, 'hub', [{ id: 'payments', name: 'payments', kind: 'team', steward: 'bob@example.com', facets: [], profile: {}, topics: {} }]);
    await s2.run({ mapping: parseMapping(`${base}defaults: { scope: payments }\n`), tickets, dryRun: false });
    const bob = (await s2.t.ctx.db.query<{ id: string }>("select id from users where email = 'bob@example.com'"))[0]!.id;
    expect((await findItem(s2.t.ctx, s2.p, 'SW:BCN-3')).item).toMatchObject({ scope: 'payments', owner: { kind: 'user', id: bob } });

    const wrong = await s2.run({ mapping: parseMapping(`${base}defaults: { owner: nobody@example.com, scope: nowhere }\n`), tickets });
    expect(wrong.unmapped['defaults']).toEqual({ 'owner → nobody@example.com (no such person or team)': 1, 'scope → nowhere (no such scope)': 1 });
    expect(await s2.run({ mapping: parseMapping(`${base}defaults: { scope: nowhere }\n`), tickets: [{ ...TICKETS[2]!, key: 'BCN-30' }], dryRun: false }).catch((e: Error) => e.message)).toContain('must place defaults first');
  });

  describe('projects moved one call at a time link to each other', () => {
    // Two projects of one tracker, each its own import: BCN-5 waits on and relates to CMT-12, and CMT-12 records the pair from its end.
    const BCN: Ticket[] = [{ ...base('BCN-5'), title: 'Pay by card', fields: { Type: f('Task'), State: f('New') }, links: [{ type: 'depends-on', key: 'CMT-12' }, { type: 'relates', key: 'CMT-12' }] }];
    const CMT: Ticket[] = [{ ...base('CMT-12'), title: 'Card vault', fields: { Type: f('Task'), State: f('New') }, links: [{ type: 'relates', key: 'BCN-5' }] }];
    const both = async (s: Awaited<ReturnType<typeof seeded>>, tickets: Ticket[], dryRun = false) => [await s.run({ tickets, dryRun }), await s.run({ tickets, dryRun, phase: 'links' })] as const;
    const linksAt = async (s: Awaited<ReturnType<typeof seeded>>, ref: string) => (await linksOf(s.t.ctx, await findItem(s.t.ctx, s.p, `SW:${ref}`))).filter((l) => !l.startsWith('came-from')).sort();

    test('the later project links to the earlier one\'s items on its own run, and a re-run of the earlier one turns its links back into item links', async () => {
      const s = await seeded();
      await both(s, BCN);
      const ticket = (key: string) => `ticket:${s.ws.slug}/youtrack#${key}`;
      expect(await linksAt(s, 'BCN-5')).toEqual([`relates: ${ticket('CMT-12')}`, `waits-on: ${ticket('CMT-12')}`]);
      // CMT-12 comes in a call later: its end of the pair links to BCN-5's item, and BCN-5 drops its link back to the ticket.
      const [dry] = await both(s, CMT, true);
      expect(dry.counts.links).toMatchObject({ relates: 1, [`resolved to items`]: 1 });
      expect(dry.counts.links['relates ticket']).toBeUndefined();
      await both(s, CMT);
      expect(await linksAt(s, 'CMT-12')).toEqual(['relates: ADA-1']);
      expect(await linksAt(s, 'BCN-5')).toEqual([`waits-on: ${ticket('CMT-12')}`]);
      // The earlier project again: its dry run counts the link it turns, and the real run makes the wait a link to the item, the pair still once.
      expect((await s.run({ tickets: BCN })).counts).toMatchObject({ kept: 1, create: 0, links: { 'resolved to items': 1 } });
      const [, linked] = await both(s, BCN);
      expect(linked.linked).toBe(1);
      expect(await linksAt(s, 'BCN-5')).toEqual(['waits-on: ADA-2']);
      expect(await linksAt(s, 'CMT-12')).toEqual(['relates: ADA-1']);
      // Once turned, another run turns nothing.
      expect((await s.run({ tickets: BCN })).counts.links['resolved to items']).toBeUndefined();
    });

    test('a re-run turns links back to a ticket on both ends of a pair into one link between the items', async () => {
      const s = await seeded();
      await both(s, BCN);
      await s.run({ tickets: CMT, dryRun: false });
      // As an import before this rule left it: CMT-12's item links back to BCN-5's ticket too.
      await link(s.t.ctx, s.p, 'ADA-2', { rel: 'relates', target: 'ticket:youtrack#BCN-5' }, 'old');
      expect((await s.run({ tickets: BCN })).counts.links['resolved to items']).toBe(2);
      await both(s, BCN);
      expect(await linksAt(s, 'BCN-5')).toEqual(['relates: ADA-2', 'waits-on: ADA-2']);
      expect(await linksAt(s, 'CMT-12')).toEqual([]);
    });
  });

  test("an import into a person's own space names that person as asker when a ticket names none, not whoever ran it (VANW-913)", async () => {
    const s = await seeded();
    const bob = (await s.t.ctx.db.query<{ id: string }>("select id from users where email = 'bob@example.com'"))[0]!.id;
    const ws = (await s.t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [s.ws.slug]))[0]!.id;
    await s.t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g-bob', $1, $2, 'user', $3, 'author')", [s.p.orgId, ws, bob]);
    const runner = await s.t.bearer('bob');
    await importTickets(s.t.ctx, runner.principal, { kind: 'SW', from: 'YouTrack https://tracker.example.com project BCN', mapping: parseMapping(MAPPING), tickets: [TICKETS[0]!], phase: 'items', dryRun: false });
    const asker = (await s.t.ctx.db.query<{ asker_id: string }>("select asker_id from items where ref = 'BCN-1'"))[0]?.asker_id;
    expect(asker).toBe(s.p.userId);
  });

  test("a help desk's tickets become requests: a closed one is resolved, only a comment the tracker calls public reaches its asker, and nobody is told", async () => {
    const s = await seeded();
    const cy = { login: 'cy', name: 'Cy', email: 'cy@example.com' };
    const ada = { login: 'ada', email: 'ada@example.com' };
    const said = (id: string, author: Ticket['reporter'], text: string, audience?: 'team' | 'public'): Ticket['comments'][number] => ({ id, author: author!, at: `2026-01-0${id}T00:00:00.000Z`, text, ...(audience ? { audience } : {}) });
    const desk = (key: string, state: string, more: Partial<Ticket> = {}): Ticket => ({ ...base(key), title: `Refund ${key}`, reporter: cy, fields: { State: f(state) }, links: [], ...more });
    const closed = '2026-02-01T00:00:00.000Z';
    const tickets = [
      desk('HELP-1', 'Pending', { comments: [said('2', cy, 'Any news?', 'public'), said('3', ada, 'The zebra ledger is wrong.', 'team'), said('4', { login: 'dan', name: 'Dan' }, 'Fixed on Friday.', 'public'), said('5', ada, 'A zebra nobody placed.')] }),
      desk('HELP-2', 'Fixed', { resolved: closed }),
      // Closed in the tracker under a state the mapping calls open: closed wins.
      desk('HELP-3', 'Pending', { resolved: closed }),
      desk('HELP-4', "Won't fix", { resolved: closed }),
    ];
    const mapping = parseMapping("connector: youtrack\nstate: State\nstates:\n  ASK: { Pending: triaged, Won't fix: declined }\n");
    const over = { kind: 'ASK', mapping, tickets };
    const dry = await s.run(over);
    expect(dry.counts).toMatchObject({ create: 4, notes: 4, public: 2, states: { 'ada/shop-requests triaged': 1, 'ada/shop-requests resolved': 2, 'ada/shop-requests declined': 1 } });
    expect(dry.unmapped[UNKNOWN_READERS]).toEqual({ 'HELP-1': 1 });
    await s.run({ ...over, dryRun: false });
    const db = s.t.ctx.db;
    expect(await db.query<{ ref: string; state: string; email: string }>("select i.ref, i.state, u.email from items i join users u on u.id = i.asker_id order by i.ref")).toEqual([
      { ref: 'HELP-1', state: 'triaged', email: 'cy@example.com' },
      { ref: 'HELP-2', state: 'resolved', email: 'cy@example.com' },
      { ref: 'HELP-3', state: 'resolved', email: 'cy@example.com' },
      { ref: 'HELP-4', state: 'declined', email: 'cy@example.com' },
    ]);
    const watched = "select i.ref from item_events e join items i on i.id = e.item_id where e.type = 'watched'";
    expect(await db.query<{ ref: string }>(watched)).toEqual([{ ref: 'HELP-1' }]);
    expect(await db.query('select kind, title from notifications')).toEqual([]);
    // Its asker reads their own word and the answer, each at the tracker's time under who wrote it, and nothing of the team's.
    const asker = (await s.t.bearer('cy')).principal;
    const found = await findReadable(s.t.ctx, asker, 'ASK:HELP-1');
    expect(found.publicly).toBe(true);
    const log = await logOf(s.t.ctx, found);
    const who = await publicActors(s.t.ctx, found.item, log.events, readerOfPublic(found));
    expect(publicNotes(log).map((e) => [e.at.slice(0, 10), who(e), 'text' in e.data ? e.data.text : ''])).toEqual([['2026-01-02', 'cy@example.com', 'Any news?'], ['2026-01-04', 'Dan', 'Fixed on Friday.']]);
    expect(await publicView(s.t.ctx, asker, found)).toMatchObject({ yours: true, open: false, watching: true, filed: '2026-01-01' });
    // The asker hears of what the team does next.
    await move(s.t.ctx, s.p, found.item.key, { to: 'resolved', note: 'Paid back.' }, 'go');
    expect((await db.query('select 1 from notifications where user_id = $1', [asker.userId])).length).toBeGreaterThan(0);
  });
});
