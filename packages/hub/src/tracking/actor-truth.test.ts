import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Principal } from '../auth/principal.ts';
import { MIGRATIONS_DIR } from '../db/migrate.ts';
import { testApp } from '../testing.ts';
import { actorOf } from './write.ts';

const signIn: Principal = { userId: 'u1', orgId: 'o1', subject: 'ada', admin: false, teamIds: [], surface: 'browser', via: 'session' };
const key: Principal = { ...signIn, surface: 'api', via: 'token', token: { id: 'tok1', kind: 'personal', scope: {} } };

describe('who acted is what the credential proves (VAN-3102)', () => {
  test('a sign-in is a person, a key with no agent is a token, a key that names an agent is an agent, and an import is an import', () => {
    expect(actorOf(signIn)).toMatchObject({ kind: 'person', agentId: null });
    expect(actorOf(signIn).tokenId).toBeUndefined();
    expect(actorOf(key)).toMatchObject({ kind: 'token', tokenId: 'tok1', agentId: null });
    expect(actorOf({ ...key, agent: { id: 'ag1', label: 'laptop' } })).toMatchObject({ kind: 'agent', tokenId: 'tok1', agentId: 'ag1' });
    expect(actorOf({ ...key, surface: 'mcp' })).toMatchObject({ kind: 'agent' });
    expect(actorOf({ ...signIn, surface: 'api', via: 'issuer', client: 'planner' })).toMatchObject({ kind: 'person', surface: 'api:planner' });
    expect(actorOf({ ...signIn, surface: 'api', via: 'issuer' })).toMatchObject({ kind: 'token' });
    expect(actorOf({ ...key, importing: true })).toMatchObject({ kind: 'import', tokenId: 'tok1' });
    expect(actorOf({ ...key, agent: { id: 'ag1', label: 'laptop' }, importing: true })).toMatchObject({ kind: 'import', agentId: 'ag1' });
  });

  test('a write through a key keeps the key on its event and shows it in the feed', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const yaml = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    const made = await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'k1' }, body: JSON.stringify({ kind: 'SW', title: 'Card form' }) });
    expect(made.status).toBeLessThan(300);
    const row = (await t.ctx.db.query<{ actor_kind: string; token_id: string | null }>("select actor_kind, token_id from item_events where type = 'created'"))[0]!;
    const tokenId = (await t.ctx.db.query<{ id: string }>('select id from tokens where user_id = $1', [me.principal.userId]))[0]!.id;
    expect(row).toEqual({ actor_kind: 'token', token_id: tokenId });
    const feed = (await t.json('/api/v1/changes', { headers: me.headers })).body['changes'] as { actorKind: string; token?: string }[];
    expect(feed[0]).toMatchObject({ actorKind: 'token', token: tokenId });
  });

  test('the relabel of the past moves only what an event proves, and audits the counts', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const yaml = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) });
    for (const [i, title] of ['Imported card form', 'Made by hand'].entries()) await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': `c${i}` }, body: JSON.stringify({ kind: 'SW', title }) });
    const db = t.ctx.db;
    const [imported, byHand] = await db.query<{ id: string; org_id: string }>('select id, org_id from items order by number');
    // The past as it was written: every event a person's, the first item carrying an import's marks.
    const created = (await db.query<{ position: string; at: Date }>("select position, at from item_events where item_id = $1 and type = 'created'", [imported!.id]))[0]!;
    await db.query(`update item_events set data = data || '{"imported": {"ticket": "BCN-2", "url": "https://tracker.example.com/issue/BCN-2", "opened": "2026-01-01T00:00:00.000Z"}}'::jsonb where position = $1`, [created.position]);
    let seq = 0;
    const add = (item: string, type: string, data: object, at: Date, idem: string | null = null) =>
      db.query("insert into item_events (id, org_id, item_id, kind_id, type, actor_id, actor_kind, surface, data, idempotency_key, answer, at) select $1, org_id, $2, kind_id, $3, actor_id, 'person', 'api', $4::jsonb, $5, 'seeded', $6 from item_events where item_id = $2 and type = 'created'", [`seeded-${++seq}`, item, type, JSON.stringify({ type, ...data }), idem, at]);
    await add(imported!.id, 'noted', { text: 'Looks good.', said: { by: null, name: 'Ada', at: '2026-01-03T00:00:00.000Z' } }, created.at);
    await add(imported!.id, 'linked', { rel: 'came-from', target: 'ticket:shop/youtrack#BCN-2' }, created.at);
    await add(imported!.id, 'attached', { name: 'form.png', fileId: 'f1' }, created.at, 'import:SW-1:5-1');
    await add(imported!.id, 'noted', { text: 'A later note by hand.' }, new Date(created.at.getTime() + 60_000));
    await add(byHand!.id, 'noted', { text: 'From the browser.' }, created.at);
    await db.query("update item_events set surface = 'browser' where data ->> 'text' = 'From the browser.'");
    await db.query("update item_events set actor_kind = 'person', token_id = null where actor_kind = 'token'");

    const sql = readFileSync(join(MIGRATIONS_DIR, '0097_actor_truth.sql'), 'utf8');
    await db.query(sql.slice(sql.indexOf('with made as')));

    const kinds = await db.query<{ type: string; text: string | null; actor_kind: string }>("select type, data ->> 'text' as text, actor_kind from item_events where item_id = $1 order by position", [imported!.id]);
    expect(kinds).toEqual([
      { type: 'created', text: null, actor_kind: 'import' },
      { type: 'noted', text: 'Looks good.', actor_kind: 'import' },
      { type: 'linked', text: null, actor_kind: 'import' },
      { type: 'attached', text: null, actor_kind: 'import' },
      { type: 'noted', text: 'A later note by hand.', actor_kind: 'token' },
    ]);
    const hand = await db.query<{ type: string; actor_kind: string }>('select type, actor_kind from item_events where item_id = $1 order by position', [byHand!.id]);
    expect(hand).toEqual([{ type: 'created', actor_kind: 'token' }, { type: 'noted', actor_kind: 'person' }]);
    const audit = await db.query<{ what: string; details: Record<string, unknown> }>("select what, details from audit where what = 'events.relabel'");
    expect(audit).toEqual([{ what: 'events.relabel', details: { import: 4, token: 2, decision: 'VAN-3102' } }]);
  });
});
