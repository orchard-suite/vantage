/** Many writers at once (VAN-3066): no blind rewrites, a lease on any thing shown wherever the thing is, and a note on a thing reaching its leaseholder and owner through the broker. */
import { beforeEach, describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, world, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';

const KIND = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const DOC = `${SAMPLE_YAML}  - { id: overview, kind: doc, title: Overview, file: pages/overview.md }
`;

const RECORD = (decision: string): string => `---
title: Prices come from one cache
status: accepted
category: 3
decided: 2026-11-01
deciders: [maintainers@example.com]
said: [decide it as written]
---

## Context

Prices are read on every page.

## Decision

${decision}

## Consequences

One place to warm.
`;

const ITEM = `---\ntitle: Cache the price list\nlabels:\n  size: small\n---\n\nFirst line.\n\nSecond line.\n`;

/** Ada's space holding a work kind, the shop document with a page, a SHOP record, and an item, written by her run-one. */
const shop = world(async (t) => {
  const me = await t.bearer('ada');
  const one = await agent(t, { ...me.headers, 'x-vantage-run': 'run-one' });
  const space = /saved (\S+)\/shop-work/.exec(await one.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] }))![1]!;
  await one.call('vantage_write', { writes: [{ address: `${space}/shop`, text: DOC }, { address: `${space}/shop/pages/overview.md`, text: '# Overview\n\nThe shop sells.\n\nPrices are cached.\n' }] });
  await one.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: space, prefix: 'SHOP', name: 'Shop decisions' } });
  await one.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Cache the prices.') }] });
  await one.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] });
  return { headers: me.headers, ownerId: me.principal.userId, space };
});

describe('many writers at once', () => {
  let t: TestApp & { made: { headers: Record<string, string>; ownerId: string; space: string } };
  let one: Agent;
  let two: Agent;
  let space: string;
  let ownerId: string;
  beforeEach(async () => {
    t = await shop();
    ({ space, ownerId } = t.made);
    // Two sessions of the same person, each its own run.
    one = await agent(t, { ...t.made.headers, 'x-vantage-run': 'run-one' });
    two = await agent(t, { ...t.made.headers, 'x-vantage-run': 'run-two' });
  });

  test('a rewrite of a thing the run never read is refused, for a record, an item, a page, and a document', async () => {
    for (const [address, text] of [
      ['SHOP-3001', RECORD('Cache nothing.')],
      ['ADA-1', ITEM.replace('First line.', 'Changed.')],
      [`${space}/shop/pages/overview.md`, '# Overview\n\nChanged.\n'],
      [`${space}/shop`, DOC.replace('node service', 'go service')],
    ] as const) {
      const r = await two.attempt('vantage_write', { writes: [{ address, text }] });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('a rewrite names the version it read: read it whole first');
    }
  });

  test('pages read at one version that cover every line count as a whole read', async () => {
    const three = await agent(t, { ...t.made.headers, 'x-vantage-run': 'run-three' });
    const first = await three.call('vantage_read', { addresses: ['SHOP-3001#L1-4'] });
    const total = Number(/lines 1-4 of (\d+)/.exec(first)![1]);
    const text = RECORD('Cache the prices, read in pages.');
    expect((await three.attempt('vantage_write', { writes: [{ address: 'SHOP-3001', text }] })).text).toContain('read it whole first');
    await three.call('vantage_read', { addresses: [`SHOP-3001#L3-${total}`] });
    expect(await three.call('vantage_write', { writes: [{ address: 'SHOP-3001', text }] })).toContain('saved SHOP-3001');
  });

  test('a rewrite from an older read merges only what the writer changed, and conflicts where both changed one place', async () => {
    // Run two reads, then run one changes another part, then run two writes its whole copy.
    const record = /=== SHOP-3001 {2}version/.test(await two.call('vantage_read', { addresses: ['SHOP-3001'] }));
    expect(record).toBe(true);
    await one.call('vantage_read', { addresses: ['SHOP-3001'] });
    await one.call('vantage_patch', { edits: [{ address: 'SHOP-3001', old: 'One place to warm.', new: 'One place to warm, at deploy.' }] });
    const merged = await two.call('vantage_write', { writes: [{ address: 'SHOP-3001', text: RECORD('Cache the prices per region.') }] });
    expect(merged).toContain('saved SHOP-3001');
    const now = await one.call('vantage_read', { addresses: ['SHOP-3001'] });
    expect(now).toContain('Cache the prices per region.');
    expect(now).toContain('One place to warm, at deploy.');

    // An item: run two holds an old copy; run one changes the title and the second line; run two changes the size and the first line.
    // The writer sends back the whole text it read, url and the hub's computed fields included.
    const held = (await two.call('vantage_read', { addresses: ['ADA-1'] })).split('\n').slice(1).join('\n');
    expect(held).toContain('url: ');
    await one.call('vantage_patch', { edits: [{ address: 'ADA-1', old: 'title: Cache the price list', new: 'title: Cache the price list per region' }, { address: 'ADA-1', old: 'Second line.', new: 'Second line, edited.' }] });
    const item = await two.call('vantage_write', { writes: [{ address: 'ADA-1', text: held.replace('size: small', 'size: medium').replace('First line.', 'First line, edited.') }] });
    expect(item).toContain('merged with what changed since version');
    const card = await one.call('vantage_read', { addresses: ['ADA-1'] });
    expect(card).toContain('title: Cache the price list per region');
    expect(card).toContain('size: medium');
    expect(card).toContain('First line, edited.');
    expect(card).toContain('Second line, edited.');
    // Both change the title from the same version: nothing is saved, and the conflict names the field.
    await two.call('vantage_read', { addresses: ['ADA-1'] });
    const latest = (await one.call('vantage_read', { addresses: ['ADA-1'] })).split('\n').slice(1).join('\n');
    await one.call('vantage_patch', { edits: [{ address: 'ADA-1', old: 'per region', new: 'per country' }] });
    const clash = await two.attempt('vantage_write', { writes: [{ address: 'ADA-1', text: latest.replace('per region', 'per city') }] });
    expect(clash.isError).toBe(true);
    expect(clash.text).toContain('(title)');
  });

  test('a lease shows on reads, lists, and the viewer, never blocks a write, renews on a call, and lets go', async () => {
    const taken = await one.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: 'SHOP-3001' } });
    expect(taken).toContain('SHOP-3001 is leased by you until');
    await one.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: `${space}/shop/pages/overview.md` } });
    // Another run is told who holds it, and does not take it.
    const refused = await two.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: 'SHOP-3001' } });
    expect(refused).toMatch(/SHOP-3001 is leased by .+ since .+, so it is not yours/);
    // Every read and list shows it.
    expect(await two.call('vantage_read', { addresses: ['SHOP-3001#decision'] })).toMatch(/=== SHOP-3001#decision .*leased by .+ since/);
    expect(await one.call('vantage_read', { addresses: ['SHOP-3001'] })).toContain('leased by you since');
    expect(await two.call('vantage_outline', { address: 'SHOP' })).toMatch(/SHOP-3001 .*; leased by .+ since/);
    expect(await two.call('vantage_outline', { address: space })).toMatch(new RegExp(`${space}/shop .*; pages/overview.md leased by .+ since`));
    const bundle = await t.app.request(`/w/${space}/shop/api/bundle`, { headers: t.made.headers });
    // A drawn bundle carries the reader's part in a header; one still drawing carries it in its body.
    const header = bundle.headers.get('x-vantage-reader');
    const reader = (header ? JSON.parse(Buffer.from(header, 'base64url').toString()) : await bundle.json()) as { hub?: { leases?: { on: string; by: string }[] } };
    expect(reader.hub?.leases?.map((l) => l.on)).toEqual(['pages/overview.md']);
    // A write by the other run saves and names the lease.
    await two.call('vantage_read', { addresses: ['SHOP-3001'] });
    const written = await two.call('vantage_patch', { edits: [{ address: 'SHOP-3001', old: 'Cache the prices.', new: 'Cache the prices each day.' }] });
    expect(written).toContain('saved SHOP-3001');
    expect(written).toMatch(/SHOP-3001 is leased by .+ since .+; a lease never stops a write/);
    // Any call the holder makes renews it; past its end, nobody holds it.
    await t.ctx.db.query("update leases set until = now() + interval '1 minute' where thing like 'record:%'");
    await one.call('vantage_read', { addresses: ['SHOP-3001#decision'] });
    const renewed = await t.ctx.db.query<{ left: number }>("select extract(epoch from until - now())::int as left from leases where thing like 'record:%'");
    expect(renewed[0]!.left).toBeGreaterThan(15 * 60);
    await t.ctx.db.query("update leases set until = now() - interval '1 second' where thing like 'record:%'");
    expect(await two.call('vantage_read', { addresses: ['SHOP-3001#decision'] })).not.toContain('leased by');
    expect(await one.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: `${space}/shop/pages/overview.md`, release: true } })).toContain('released your lease');
    expect(await two.call('vantage_outline', { address: space })).not.toContain('leased by');
  });

  test("a note on any thing goes on the broker naming who leases it and who owns it, and an item's lease is its claim", async () => {
    await t.ctx.db.query("insert into event_broker (broker) values ('test') on conflict (singleton) do update set broker = excluded.broker");
    await one.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: `${space}/shop#views.context` } });
    const said = await two.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: `${space}/shop#views.context`, note: 'Is the cache box staying?', ask: true } });
    expect(said).toContain(`asked on ${space}/shop#views.context`);
    const events = await t.ctx.db.query<{ type: string; subject: string; data: { leaseholder: { run: string; person: string } | null; owner: string | null; text: string } }>("select type, subject, data from event_outbox where type like 'vantage.thing.%'");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'vantage.thing.asked', subject: `${space}/shop#views.context`, data: { text: 'Is the cache box staying?', owner: ownerId, leaseholder: { run: 'run-one', person: ownerId } } });
    // An agent's question tells the person it acts for, through Dispatch.
    const told = await t.ctx.db.query<{ kind: string; title: string }>("select kind, title from notifications where kind = 'question' and user_id = $1", [ownerId]);
    expect(told.some((n) => n.title.includes(`asks on ${space}/shop#views.context`))).toBe(true);
    // On an item the lease is the claim, and the note is the item's own.
    expect(await one.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: 'ADA-1' } })).toContain('ADA-1 is claimed by you');
    expect(await two.call('vantage_tool', { tool: 'vantage_lease', arguments: { address: 'ADA-1', note: 'I changed the size.' } })).toContain('ADA-1');
    expect(await one.call('vantage_read', { addresses: ['ADA-1#notes'] })).toContain('I changed the size.');
  });
});
