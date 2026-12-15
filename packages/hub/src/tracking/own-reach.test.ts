/** Estate reach opens a place a read names; a read across the hub is an admin's or org reader's own, as anyone's (VAN-3132). */
import { describe, expect, test } from 'bun:test';
import { testUser, world } from '../testing.ts';
import { find } from './read.ts';
import { put } from './write.ts';
import { mapOf } from './scope-map.ts';

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const send = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  expect((await send('/workspaces', { name: 'Ships' })).status).toBe(201);
  expect((await send('/workspaces/ships/documents', { yaml: 'title: Ships work\nkind: { prefix: SHW, name: Ships work, base: work-item }\nviews: []\n' })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Paint the hulls', owner: 'me' }, 'a1');
  const ships = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'ships'"))[0]!.id;
  const admin = (await testUser(t.ctx, 'cy', { admin: true })).principal;
  const reader = (await testUser(t.ctx, 'rue', { reader: true })).principal;
  return { ada, admin, reader, ships };
});

async function seeded() {
  const t = await base();
  const { ada, admin, reader, ships } = t.made;
  const send = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  return { t, ships, admin, reader };
}

const keys = (r: { rows: readonly { key: string }[] }): string[] => r.rows.map((x) => x.key);

describe('estate reach', () => {
  for (const who of ['admin', 'reader'] as const) {
    test(`an org ${who}'s read across the hub holds only their own spaces' work`, async () => {
      const w = await seeded();
      const p = w[who];
      expect(keys(await find(w.t.ctx, p, { open: true }))).toEqual([]);
      expect(keys(await find(w.t.ctx, p, { q: 'hulls' }))).toEqual([]);
    });

    test(`an org ${who} still opens a space, a kind, or an item they name`, async () => {
      const w = await seeded();
      const p = w[who];
      expect(keys(await find(w.t.ctx, p, { workspaces: [w.ships] }))).toEqual(['SHW-1']);
      expect(keys(await find(w.t.ctx, p, { kinds: ['SHW'] }))).toEqual(['SHW-1']);
      expect(keys(await find(w.t.ctx, p, { keys: ['SHW-1'] }))).toEqual(['SHW-1']);
    });

    test(`an org ${who}'s own Map draws none of a space they are not in`, async () => {
      const w = await seeded();
      const p = w[who];
      const own = (await w.t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [p.userId]))[0];
      if (!own) return;
      for (const mode of ['mine', 'everything'] as const) expect((await mapOf(w.t.ctx, p, own.slug, { mode })).items).toEqual([]);
    });
  }
});
