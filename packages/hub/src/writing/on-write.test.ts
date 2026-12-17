/** An item write hears what reads hard by the organization's rules, which a Platform admin sets, and the guide follows them (VAN-3150). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { put } from '../tracking/write.ts';
import { read } from '../text/read.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const HARD = 'Under SHOP-2001, per the plan.\n\n## Done when\n\n- The `prices` route answers from the cache, which `api/prices.ts` reads through `cache.get`, under load.\n';
const PLAIN = 'Shoppers see prices at once.\n\n## Done when\n\n- Prices show in under a second.\n  - The `prices` load test passes.\n';

async function world() {
  const t = await bare();
  const me = await t.bearer('author');
  const admin = await t.bearer('admin-1', { admin: true });
  const other = await t.bearer('writer-2', { admin: false });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { t, p: me.principal, other: other.headers, admin: admin.headers };
}

describe('the writing rules on a write (VAN-3150)', () => {
  test('a hard item is kept and its answer says what to fix; a plain one and a mirrored one hear nothing', async () => {
    const { t, p } = await world();
    const hard = await put(t.ctx, p, { kind: 'SW', title: 'Prices answer from the cache', body: HARD }, 'k1');
    expect(hard.status).toBe('done');
    expect(hard.line).toContain('reads hard for a person (guide#writing-an-item): 1) Done when line 1 holds code');
    expect(hard.line).toContain('SHOP-2001 is named by key alone');
    const plain = await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once', body: PLAIN }, 'k2');
    expect(plain.line).not.toContain('reads hard');
    const edited = await put(t.ctx, p, { item: plain.key, edits: [{ old: 'Shoppers see prices at once.', new: 'Under SHOP-2001, prices change.' }] }, 'k3');
    expect(edited.line).toContain('SHOP-2001 is named by key alone');
  });

  test("an agent's title a newcomer cannot read is refused with its fix; a person's is kept and warned (VAN-0023)", async () => {
    const { t, p } = await world();
    const agent = { ...p, surface: 'mcp' as const };
    const bad = 'A rule on the work type that the hub runs with no model';
    await expect(put(t.ctx, agent, { kind: 'SW', title: bad }, 'a1')).rejects.toThrow(/would stop a person new to the program: 1\) "the hub" is the hub's word; say "Vantage"; 2\) "no model" is the hub's word; say "no AI"/);
    await expect(put(t.ctx, agent, { kind: 'SW', title: 'Investigate SHOP-12 cache misses' }, 'a2')).rejects.toThrow(/names SHOP-12 by key.*opens with "Investigate"/);
    await expect(put(t.ctx, agent, { kind: 'SW', title: 'feat(api): `prices.ts` reads the cache' }, 'a3')).rejects.toThrow(/holds code.*opens with a tag/);
    const plain = await put(t.ctx, agent, { kind: 'SW', title: 'Checkout shows a total of $0 after a coupon is removed' }, 'a4');
    expect(plain.status).toBe('done');
    await expect(put(t.ctx, agent, { item: plain.key, title: bad }, 'a5')).rejects.toThrow(/would stop a person new/);
    const person = await put(t.ctx, p, { kind: 'SW', title: bad }, 'a6');
    expect(person.status).toBe('done');
    expect(person.line).toContain('"the hub" is the hub\'s word; say "Vantage"');
  });

  test('a Platform admin sets the rules and goes back to the defaults; nobody else may', async () => {
    const { t, p, other, admin } = await world();
    const before = await t.json('/api/v1/admin/writing', { headers: admin });
    expect(before.body['custom']).toBe(false);
    const writing = { ...(before.body['writing'] as Record<string, unknown>), limits: { title: 30, opening: 160, line: 25 }, sections: { why: 'Why', out: 'Not in this', agent: 'Details' } };
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: other, body: JSON.stringify(writing) })).status).toBe(403);
    const saved = await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify(writing) });
    expect(saved.body['status']).toBe('saved');
    expect((await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once for every shopper' }, 'k4')).line).toContain('the title is 37 characters; keep it to 30');
    const guide = await read(t.ctx, p, ['guide#writing-an-item']);
    expect(guide.text).toContain('- A title is at most 30 characters,');
    expect(guide.text).toContain('## Details');
    const off = await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ ...writing, warn: false }) });
    expect(off.body['status']).toBe('saved');
    expect((await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once for every shopper', body: HARD }, 'k5')).line).not.toContain('reads hard');
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ ...writing, sections: { why: 'Done when', out: 'Out', agent: 'Details' } }) })).status).toBe(400);
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ reset: true }) })).body['status']).toBe('saved');
    expect((await read(t.ctx, p, ['guide#writing-an-item'])).text).toContain('- A title is at most 65 characters,');
  });
});
