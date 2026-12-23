/** A space's orders (VAN-5049), read for several spaces at once as each reads its own. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { put } from '../tracking/write.ts';
import { listsFor } from '../tracking/projects.ts';
import { ordersOf, ordersView } from './orders-model.ts';

const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const personal = async (h: Record<string, string>) => ((await t.json('/api/v1/workspaces', { headers: h })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  const own = await personal(ada.headers);
  const theirs = await personal(bob.headers);
  await listsFor(t.ctx, own.id);
  const p = ada.principal;
  const one = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  const two = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Show the prices', owner: 'me' }, 'g2')).key;
  await put(t.ctx, p, { kind: `${own.slug}/orders`, title: 'Ship the price cache', waits: [one] }, 'o1');
  await put(t.ctx, p, { kind: `${own.slug}/orders`, title: 'Ship the price page', waits: [two] }, 'o2');
  return { p, own, theirs };
});

test("several spaces' orders read together are each space's own, as one space reads them", async () => {
  const w = await desk();
  const { p, own, theirs } = w.made;
  const both = await ordersOf(w.ctx, p, [own.id, theirs.id]);
  const alone = await ordersView(w.ctx, p, { workspace: own.id });
  expect(alone.rows).toHaveLength(2);
  expect(both.get(own.id)).toEqual(alone);
  expect(both.get(theirs.id)).toEqual(await ordersView(w.ctx, p, { workspace: theirs.id }));
  expect(both.get(theirs.id)!.rows).toHaveLength(0);
});
