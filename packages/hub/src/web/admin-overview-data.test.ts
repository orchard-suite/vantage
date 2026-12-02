import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { actsByDay } from './admin-overview-data.ts';

describe('the Overview counts who acted by what each credential proves (VAN-3102)', () => {
  test('people, agents, and tokens by day, the other kinds apart, and the day the log starts', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) });
    for (const k of ['a', 'b', 'c']) await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': k }, body: JSON.stringify({ kind: 'SW', title: `Card ${k}` }) });
    const rows = await t.ctx.db.query<{ position: string; org_id: string }>("select position, org_id from item_events where type = 'created' order by position");
    await t.ctx.db.query("update item_events set actor_kind = 'import' where position = $1", [rows[1]!.position]);
    await t.ctx.db.query("update item_events set actor_kind = 'app' where position = $1", [rows[2]!.position]);
    const acts = await actsByDay(t.ctx.db, rows[0]!.org_id);
    const today = acts.days[acts.days.length - 1]!;
    expect(acts.days).toHaveLength(30);
    expect(today).toMatchObject({ people: 0, agents: 0, tokens: 1 });
    expect([acts.imports, acts.apps, acts.hub]).toEqual([1, 1, 0]);
    expect(acts.since).toBe(today.day);
  });
});
