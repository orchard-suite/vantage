import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { testUser } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { timelineOf } from '../web/item-timeline.ts';
import { f, MAPPING, seeded, ticket, type Mirrored } from './mirror-kit.ts';

const CY = { login: 'acct-cy', name: 'Cy Example' };

/** A ticket Cy reported, holds, and commented on, with Jira's history of who changed what. */
const cyTicket = (over: Partial<Ticket> = {}): Ticket =>
  ticket('SHOP-1', {
    reporter: CY,
    fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: { type: 'people', people: [CY] }, Priority: f('High') },
    comments: [{ id: 'c1', author: CY, at: '2026-01-01T12:00:00.000Z', text: 'Draft attached.' }],
    history: [
      { id: 'h1', by: CY, at: '2026-01-01T09:00:00.000Z', changes: [{ field: 'Due date', to: '2026-12-03' }] },
      { id: 'h2', by: { login: 'acct-app', name: 'Automation for Jira', system: true }, at: '2026-01-01T10:00:00.000Z', changes: [{ field: 'Status', from: 'Backlog', to: 'To Do' }] },
      { id: 'h3', by: CY, at: '2026-01-01T11:00:00.000Z', changes: [{ field: 'Description' }] },
    ],
    ...over,
  });

const itemRow = async (s: Mirrored) =>
  (await s.t.ctx.db.query<{ owner_id: string | null; asker_id: string | null; id: string }>("select id, owner_id, (select (data ->> 'askerId') from item_events e where e.item_id = i.id and type = 'created') as asker_id from items i where key = 'SHOP-1'"))[0]!;

const timeline = async (s: Mirrored) => (await timelineOf(s.t.ctx, await findItem(s.t.ctx, s.ada.principal, 'SHOP-1'))).entries;

describe("a tracker's people come across as people, and its history as who changed what (VAN-3090)", () => {
  test('a person the hub does not know becomes one pending person, named as Jira names them, who owns, asks, and comments', async () => {
    const s = await seeded();
    expect(await s.push([cyTicket()])).toMatchObject({ created: 1, notes: 1, warnings: [] });
    const people = await s.t.ctx.db.query<{ id: string; display_name: string; email: string | null; pending: boolean }>("select id, display_name, email, pending_since is not null as pending from users where subject like 'pending:tracker:%'");
    expect(people).toEqual([{ id: expect.any(String), display_name: 'Cy Example', email: null, pending: true }]);
    const cy = people[0]!.id;
    expect(await itemRow(s)).toMatchObject({ owner_id: cy, asker_id: cy });
    const address = await s.t.ctx.db.query<{ address: string; source: string }>('select address, source from person_addresses where user_id = $1', [cy]);
    expect(address).toEqual([{ address: 'tracker:example.atlassian.net/acct-cy', source: 'tracker' }]);
    const said = await s.t.ctx.db.query<{ by: string }>("select data -> 'said' ->> 'by' as by from item_events where type = 'noted'");
    expect(said).toEqual([{ by: cy }]);
    const mirror = await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { headers: s.ada.headers });
    expect(Object.keys(mirror.body['unmapped'] as object)).not.toContain('people');
    expect(mirror.body['mapping']).toBe(MAPPING);
  });

  test("Jira's history comes across once, by its people at Jira's time, and the timeline reads in the order things happened", async () => {
    const s = await seeded();
    await s.push([cyTicket()]);
    await s.push([cyTicket({ title: 'Renamed', updated: '2026-01-03T00:00:00.000Z', history: [...cyTicket().history!, { id: 'h4', by: CY, at: '2026-01-02T08:00:00.000Z', changes: [{ field: 'Summary', from: 'Ticket SHOP-1', to: 'Renamed' }] }] })]);
    const tracked = await s.t.ctx.db.query<{ ref: string }>("select data -> 'said' ->> 'ref' as ref from item_events where type = 'tracked' order by position");
    expect(tracked.map((x) => x.ref)).toEqual(['h1', 'h2', 'h3', 'h4']);
    const entries = await timeline(s);
    const said = entries.map((e) => [e.who, e.by, e.what]);
    expect(said).toEqual([
      ['Cy Example', 'person', 'opened it in Jira'],
      ['Cy Example', 'person', 'changed it in Jira'],
      ['Jira automation', 'person', 'changed it in Jira'],
      ['Cy Example', 'person', 'changed it in Jira'],
      ['Cy Example', 'person', 'commented in Jira'],
      ['Cy Example', 'person', 'changed it in Jira'],
      ...entries.slice(6).map((e) => [e.who, e.by, e.what]),
    ]);
    expect(entries[1]!.changes).toEqual([{ field: 'Due date', to: '2026-12-03' }]);
    // What the mirror itself did reads as Jira, never as "a person"; its reads of each change are left out, since the history says them.
    expect(entries.slice(6).every((e) => e.by === 'tracker' && e.who === 'Jira')).toBe(true);
    expect(entries.some((e) => e.what === 'read a change from its tracker')).toBe(false);
    expect(entries.some((e) => e.who === 'a person')).toBe(false);
  });

  test('a mapping line that gives their email lets them sign in and own it all, and one that names a signed-in person brings the pending one into them', async () => {
    const s = await seeded();
    await s.push([cyTicket(), cyTicket({ key: 'SHOP-2', url: 'https://example.atlassian.net/browse/SHOP-2', history: [], comments: [] })]);
    const pending = (await s.t.ctx.db.query<{ id: string }>("select id from users where subject = 'pending:tracker:example.atlassian.net/acct-cy'"))[0]!.id;
    const withCy = MAPPING.replace('acct-bob: bob@example.com }', 'acct-bob: bob@example.com, acct-cy: cy@example.com }');
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: withCy }) })).status).toBe(200);
    await s.push([cyTicket()]);
    expect((await s.t.ctx.db.query<{ email: string }>('select email from users where id = $1', [pending]))[0]!.email).toBe('cy@example.com');
    const signedIn = await testUser(s.t.ctx, 'cy');
    expect(signedIn.principal.userId).toBe(pending);

    // Bob signed in long ago; a mapping that says the account is his moves its items to him.
    const toBob = MAPPING.replace('acct-bob: bob@example.com }', 'acct-bob: bob@example.com, acct-dee: bob@example.com }');
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING }) })).status).toBe(200);
    const DEE = { login: 'acct-dee', name: 'Dee' };
    await s.push([ticket('SHOP-3', { fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: { type: 'people', people: [DEE] }, Priority: f('High') } })]);
    const dee = (await s.t.ctx.db.query<{ id: string }>("select id from users where subject = 'pending:tracker:example.atlassian.net/acct-dee'"))[0]!.id;
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: toBob }) })).status).toBe(200);
    await s.push([ticket('SHOP-3', { fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: { type: 'people', people: [DEE] }, Priority: f('High') } })]);
    const owner = (await s.t.ctx.db.query<{ owner_id: string }>("select owner_id from items where key = 'SHOP-3'"))[0]!.owner_id;
    expect(owner).toBe(s.bob.principal.userId);
    expect((await s.t.ctx.db.query<{ disabled: boolean }>('select disabled_at is not null as disabled from users where id = $1', [dee]))[0]!.disabled).toBe(true);
  });

  test('a mapping line of ~ still leaves a person out, and what the mapping could not place stays said until it changes', async () => {
    const s = await seeded();
    const parked = cyTicket({ fields: { 'Issue Type': f('Task'), Status: f('Parked'), Assignee: { type: 'people', people: [CY] }, Priority: f('High') } });
    await s.push([parked]);
    const cy = (await itemRow(s)).owner_id;
    expect(cy).not.toBe(null);
    // Mapped to ~ later, the person is left out of what comes next, and the item keeps the owner it had: nothing falls back to anyone.
    const leaveOut = MAPPING.replace('acct-bob: bob@example.com }', 'acct-bob: bob@example.com, acct-cy: ~ }');
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: leaveOut }) })).status).toBe(200);
    await s.push([parked]);
    expect((await itemRow(s)).owner_id).toBe(cy);
    const said = async () => (await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { headers: s.ada.headers })).body['unmapped'];
    const before = await said();
    expect(Object.keys(before as object)).toContain('state shop-jira/shop');
    // A later run that reads nothing new keeps what the earlier one could not place.
    await s.push([]);
    expect(await said()).toEqual(before);
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING }) })).status).toBe(200);
    expect(await said()).toEqual({});
  });
});
