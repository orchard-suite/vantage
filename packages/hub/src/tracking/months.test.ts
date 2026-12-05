import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { put } from './write.ts';
import { makeMonths } from './store.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const pieces = async (t: Awaited<ReturnType<typeof testApp>>): Promise<string[]> =>
  (await t.ctx.db.query<{ name: string }>("select c.relname as name from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'item_events'::regclass order by 1")).map((r) => r.name);

describe('the event log is split by month (VAN-3122)', () => {
  test('a month piece is made before it is needed, once, and an event lands in its month', async () => {
    const t = await testApp();
    const ahead = new Date(Date.now() + 400 * 86_400_000);
    const month = `item_events_${ahead.toISOString().slice(0, 7).replace('-', '')}`;
    expect(await pieces(t)).not.toContain(month);
    expect(await makeMonths(t.ctx.db, [ahead.toISOString()])).toBe(1);
    expect(await makeMonths(t.ctx.db, [ahead.toISOString()])).toBe(0);
    expect(await pieces(t)).toContain(month);
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices' }, 'k1');
    const now = `item_events_${new Date().toISOString().slice(0, 7).replace('-', '')}`;
    expect((await t.ctx.db.query<{ n: number }>(`select count(*)::int as n from ${now}`))[0]!.n).toBeGreaterThan(0);
    await t.ctx.db.close();
  });

  test('an event id and a write key are unique across every month, in tables of their own', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const first = await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices' }, 'k1');
    // The same key sent again answers what it answered, and writes nothing.
    expect((await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices' }, 'k1')).status).toBe('repeat');
    const ids = await t.ctx.db.query<{ n: number }>('select (select count(*)::int from item_events) - (select count(*)::int from item_event_ids) as n');
    expect(ids[0]!.n).toBe(0);
    const keys = await t.ctx.db.query<{ key: string; answer: string }>('select key, answer from item_event_keys');
    expect(keys).toEqual([{ key: 'k1', answer: first.line }]);
    const id = (await t.ctx.db.query<{ id: string }>('select id from item_events limit 1'))[0]!.id;
    await expect(t.ctx.db.query('insert into item_event_ids (id, position) values ($1, 0)', [id])).rejects.toThrow();
    await t.ctx.db.close();
  });
});
