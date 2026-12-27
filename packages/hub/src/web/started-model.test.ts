/** A space's started work (VAN-3211), read for several spaces at once as each reads its own. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { put } from '../tracking/write.ts';
import { startItem } from '../tracking/start.ts';
import { listsFor } from '../tracking/projects.ts';
import { startedOf, startedView } from './started-model.ts';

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
  await startItem(t.ctx, p, one, true, 's1', 'Ship the price cache');
  await startItem(t.ctx, p, two, true, 's2');
  return { p, own, theirs };
});

test("several spaces' started work read together is each space's own, as one space reads it", async () => {
  const w = await desk();
  const { p, own, theirs } = w.made;
  const both = await startedOf(w.ctx, p, [own.id, theirs.id]);
  const alone = await startedView(w.ctx, p, { workspace: own.id });
  expect(alone.rows).toHaveLength(2);
  expect(both.get(own.id)).toEqual(alone);
  expect(both.get(theirs.id)).toEqual(await startedView(w.ctx, p, { workspace: theirs.id }));
  expect(both.get(theirs.id)!.rows).toHaveLength(0);
  expect((await startedView(w.ctx, p, { person: true })).rows.map((r) => r.title).sort()).toEqual(['Cache the prices', 'Show the prices']);
});
