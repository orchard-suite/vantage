/** Friction on a piece of work (VAN-3180 point 10): snags count against the top item, read through the people's events, never the log across items (VAN-3122). */
import { expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import { put } from '../tracking/write.ts';
import { ask } from '../tracking/questions.ts';
import { keepTops } from './tops.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const PLAN = 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n';
const hub = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const yaml of [WORK, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { me };
});

test('a question on a part counts against its top epic, a loose item counts its own, and a second pass replaces the day', async () => {
  const t = await hub();
  const { me } = t.made;
  await put(t.ctx, me.principal, { kind: 'PLAN', title: 'Prices answer fast', owner: 'me' }, 'p1');
  const epic = (await t.ctx.db.query<{ key: string }>("select key from items where title = 'Prices answer fast'"))[0]!.key;
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the price list', parent: epic }, 'w1');
  const part = (await t.ctx.db.query<{ key: string }>("select key from items where title = 'Cache the price list'"))[0]!.key;
  await ask(t.ctx, me.principal, part, 'Which region?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
  await ask(t.ctx, me.principal, part, 'How long?', 'a2', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Loose one' }, 'w2');
  const loose = (await t.ctx.db.query<{ key: string }>("select key from items where title = 'Loose one'"))[0]!.key;
  await ask(t.ctx, me.principal, loose, 'Why?', 'a3', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
  await settleModels(t.ctx);
  await keepTops(t.ctx.db, me.principal.orgId, new Date(Date.now() - 86_400_000));
  const rows = await t.ctx.db.query<{ key: string; n: number }>('select i.key, sum(t.n)::int as n from top_days t join items i on i.id = t.item_id group by 1 order by 1');
  expect(rows).toEqual([{ key: epic, n: 2 }, { key: loose, n: 1 }].sort((a, b) => a.key.localeCompare(b.key)));
  // A second pass replaces, never adds.
  await keepTops(t.ctx.db, me.principal.orgId, new Date(Date.now() - 86_400_000));
  expect(await t.ctx.db.query('select i.key, sum(t.n)::int as n from top_days t join items i on i.id = t.item_id group by 1 order by 1')).toEqual(rows);
});
