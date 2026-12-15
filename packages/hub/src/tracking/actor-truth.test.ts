import { describe, expect, test } from 'bun:test';
import type { Principal } from '../auth/principal.ts';
import { bare } from '../testing.ts';
import { actorOf } from './write.ts';

const signIn: Principal = { userId: 'u1', orgId: 'o1', subject: 'ada', teamIds: [], surface: 'browser', via: 'session' };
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
    const t = await bare();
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
});
