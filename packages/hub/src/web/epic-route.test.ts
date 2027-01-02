/** Where an epic fits in the plan: when a wait on another epic is over, and what a reader who may not open that epic is told. */
import { expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { findReadable } from '../tracking/access.ts';
import { link } from '../tracking/link-write.ts';
import { put } from '../tracking/write.ts';
import { epicRoute, epicsAround } from './epic-route.ts';
import { itemHref } from './item-href.ts';
import { parentTurn } from './item-parent.ts';

const WORK = (prefix: string): string => `title: Built work\nkind: { prefix: ${prefix}, name: Built work, base: agentic-work, parts: [${prefix}] }\nviews: []\n`;

/** Ada works in Shop and Dock; cy reads Shop alone. The shop's epic waits on the dock's, part by part, and an errand that is no epic stands between it and the last one. */
const shop = world(async (t) => {
  const [ada, cy] = [await t.bearer('ada', { admin: false }), await t.bearer('cy', { admin: false })];
  const send = async (path: string, body: unknown, method = 'POST'): Promise<void> => expect((await t.json(`/api/v1${path}`, { method, headers: ada.headers, body: JSON.stringify(body) })).status).toBeLessThan(300);
  for (const [name, slug, prefix] of [['Shop', 'shop', 'SW'], ['Dock', 'dock', 'DW']] as const) {
    await send('/workspaces', { name });
    await send(`/workspaces/${slug}/documents`, { yaml: WORK(prefix) });
  }
  await send('/workspaces/shop/members', { members: [{ who: 'cy@example.com', role: 'viewer' }] }, 'PUT');
  const file = async (kind: string, title: string, parent?: string): Promise<string> => (await put(t.ctx, ada.principal, { kind, title, ...(parent ? { parent } : {}) }, `f-${title}`)).key;
  const epic = async (kind: string, title: string): Promise<readonly [string, string, string]> => {
    const top = await file(kind, title);
    return [top, await file(kind, `${title}, first`, top), await file(kind, `${title}, last`, top)];
  };
  const [tags, list, signs] = [await epic('SW', 'Print the tags'), await epic('DW', 'Count the crates'), await epic('SW', 'Hang the signs')];
  const errand = await file('SW', 'Order the paper');
  const waits = (a: string, b: string): Promise<unknown> => link(t.ctx, ada.principal, a, { rel: 'waits-on', target: b }, `w-${a}-${b}`);
  await waits(tags[1], list[1]);
  await waits(tags[2], tags[1]);
  await waits(signs[1], errand);
  await waits(errand, tags[2]);
  await settleModels(t.ctx);
  return { ada: ada.principal, cy: cy.principal, tags, list, signs, errand };
});

test('a wait on an epic is over when the part it named ships, and what the reader may not open is never named', async () => {
  const t = await shop();
  const { ada, cy, tags, list, signs, errand } = t.made;
  const route = async (p: Principal, key: string) => epicRoute(t.ctx, p, await findReadable(t.ctx, p, key));
  const done = (key: string): Promise<unknown> => t.ctx.db.query("update item_rows set state = 'done', class = 'done' where key = $1", [key]);
  const open = (r: Awaited<ReturnType<typeof route>>): Record<string, number> => Object.fromEntries(r!.waits.map(([a, b, still]) => [`${r!.nodes[a]!.key} on ${r!.nodes[b]!.key}`, still]));
  const ahead = `${tags[0]} on ${list[0]}`;
  const behind = `${signs[0]} on ${tags[0]}`;

  const before = await route(ada, tags[0]);
  expect(open(before)).toEqual({ [ahead]: 1, [behind]: 1 });
  expect(before!.must).toEqual([{ key: list[0], name: 'Count the crates', url: itemHref('dock', list[0]), parts: 1 }]);
  expect(before!.needs[signs[0]]!.rows.map((r) => r.title)).toEqual(['Print the tags, last']);
  // An epic's own parts wait on each other without the epic waiting on itself, and an errand is no epic.
  expect(before!.nodes.map((n) => n.key).sort()).toEqual([list[0], signs[0], tags[0]].sort());
  expect(await route(ada, errand)).toBeUndefined();

  // A part someone holds is under way on the route, as its page says, before its state moves.
  const parts = async (): Promise<readonly string[]> => (await route(ada, tags[0]))!.nodes.find((n) => n.key === tags[0])!.parts;
  expect(await parts()).toEqual(['later', 'later']);
  await t.ctx.db.query("update item_rows set claim_until = now() + interval '1 hour' where key = $1", [tags[2]]);
  expect(await parts()).toEqual(['working', 'later']);

  await done(list[1]);
  const after = await route(ada, tags[0]);
  expect(after!.nodes.find((n) => n.key === list[0])!.state).not.toBe('shipped');
  expect(open(after)).toEqual({ [ahead]: 0, [behind]: 1 });
  expect(after!.must).toEqual([]);

  // Once it ships, the epic whose part it needed still stands before it, open as that epic is.
  await Promise.all([tags[0], tags[1], tags[2]].map(done));
  expect(open(await route(ada, tags[0]))).toEqual({ [ahead]: 0, [behind]: 0 });
  await t.ctx.db.query("update item_rows set state = 'filed', class = 'not-started' where key = $1", [list[1]]);
  expect(open(await route(ada, tags[0]))).toEqual({ [behind]: 0 });

  // Cy reads the shop alone: the dock's epic is said to be there, and nothing of it is told.
  const seen = await route(cy, tags[0]);
  expect(seen!.hidden).toBe(true);
  const all = await epicsAround(t.ctx, cy, await findReadable(t.ctx, cy, tags[0]), 'all');
  for (const told of [seen, all]) {
    expect(told!.nodes.map((n) => n.key).sort()).toEqual([signs[0], tags[0]].sort());
    expect(JSON.stringify(told)).not.toMatch(/crates|dock|DW-/i);
  }
});

test('a part that holds parts of its own is never called an epic on their pages', async () => {
  const t = await shop();
  const { ada, tags } = t.made;
  const word = async (key: string) => (await parentTurn(t.ctx, ada, (await findReadable(t.ctx, ada, key)).item.id))?.word;
  await put(t.ctx, ada, { kind: 'SW', title: 'Cut the paper', labels: { type: 'task' }, parent: tags[1] }, 'f-cut');
  expect(await word(tags[0])).toBe('Epic');
  expect(await word(tags[1])).toBe('Work');
});
