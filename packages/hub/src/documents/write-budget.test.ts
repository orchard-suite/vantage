/**
 * A write's statement budget: a save sends the statements of what changed.
 * A patch of one line costs the same on a document of two pages as on one
 * of twenty, however many documents its pages name, and however many scopes
 * and standards the hub holds. A save over its budget fails here; lower a
 * budget when a save needs fewer.
 */
import { beforeAll, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { world, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Db } from '../db/db.ts';
import { rebuildNow } from '../standards/publish.ts';

// One of each is the read of the words records retired, which the answer names when the text sent holds one, one the read of the agent its token names, since whoever calls /mcp is an agent (VAN-2009), one the ask for a look at the steps whose check reads this hub (VAN-3188), and one the read of what the claims the document holds rest on, which a save compares with what it brings.
const BUDGETS = { write: 54, patch: 58 };
const SCOPES = 40;

let t: TestApp;
let ada: Agent;
let sent = 0;

/** The hub's database, counting every statement, in a transaction or out of one. */
const counting = (db: Db): Db =>
  Object.assign(Object.create(db) as Db, {
    query: ((text: string, params?: readonly unknown[]) => (sent++, db.query(text, params))) as Db['query'],
    transaction: (<T>(fn: (tx: Db) => Promise<T>) => db.transaction((tx) => fn(counting(tx)))) as Db['transaction'],
  });

/** A document of `pages` pages, each naming a box of one other document. */
const book = (slug: string, pages: number) => [
  { address: `shop/${slug}`, text: `title: ${slug}\nviews:\n${Array.from({ length: pages }, (_, i) => `  - id: p${i}\n    kind: doc\n    title: Page ${i}\n    file: pages/p${i}.md\n`).join('')}` },
  ...Array.from({ length: pages }, (_, i) => ({ address: `shop/${slug}/pages/p${i}.md`, text: `# Page ${i}\n\nThe order goes through [[note-${i}>box]].\n\nLine ${i} ends here.\n` })),
];

const statementsOf = async (call: () => Promise<unknown>): Promise<number> => {
  sent = 0;
  await call();
  return sent;
};

/** An estate of many stewarded scopes with standards to carry, and Ada's Shop of notes and a small and a large book. */
const estate = world(async (t) => {
  const admin = await agent(t, (await t.bearer('root', { admin: true })).headers);
  const shop = await agent(t, (await t.bearer('ada')).headers);
  const teams = Array.from({ length: SCOPES }, (_, i) => `  - id: team-${i}\n    name: Team ${i}\n    kind: team\n    parent: acme\n    steward: lead${i}@example.com\n`).join('');
  await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Org' } });
  await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'org', prefix: 'ORG', name: 'Org decisions' } });
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: `source: hub\nscopes:\n  - id: acme\n    name: Acme\n    kind: organization\n${teams}workspaces:\n  org: acme\n` }] });
  for (let i = 0; i < 5; i++) {
    const header = stringify({ title: `Rule ${i}`, status: 'accepted', category: 2, decided: '2026-11-01', deciders: ['maintainers@example.com'], said: ['Decide it as written.'], position: { line: `Rule ${i} holds.`, binding: 'must', binds: ['people'] } });
    await admin.call('vantage_write', { writes: [{ address: 'ORG', text: `---\n${header}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nThen.\n` }] });
  }
  await shop.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
  await shop.call('vantage_write', { writes: Array.from({ length: 20 }, (_, i) => ({ address: `shop/note-${i}`, text: `title: Note ${i}\nnodes:\n  - id: box\n    name: Box ${i}\n` })) });
  await shop.call('vantage_write', { writes: [...book('small', 2), ...book('large', 20)] });
  return {};
});

/** The tests share one hub, its database counting every statement. */
beforeAll(async () => {
  t = await estate();
  ada = await agent(t, (await t.bearer('ada')).headers);
  // A rewrite names the version its session read.
  await ada.call('vantage_read', { addresses: ['shop/note-3'] });
  Object.assign(t.ctx, { db: counting(t.ctx.db) });
  // The first save reads the facts every process then holds, such as who is here.
  await ada.call('vantage_patch', { edits: [{ address: 'shop/small/pages/p0.md', old: 'Line 0 ends', new: 'Line none ends' }] });
});

test('a patch of one line sends as many statements on a document of twenty pages as on one of two, within its budget', async () => {
  const patch = (slug: string) => statementsOf(() => ada.call('vantage_patch', { edits: [{ address: `shop/${slug}/pages/p1.md`, old: 'Line 1 ends', new: 'Line one ends' }] }));
  const small = await patch('small');
  const large = await patch('large');
  expect(large).toBe(small);
  expect(large).toBeLessThanOrEqual(BUDGETS.patch);
});

test("a write of a document that cites no line builds no standard, however many scopes the estate has, within its budget", async () => {
  const before = (await t.ctx.db.query<{ n: number }>('select count(*)::int as n from standard_editions'))[0]!.n;
  const write = await statementsOf(() => ada.call('vantage_write', { writes: [{ address: 'shop/note-3', text: 'title: Note three\nnodes:\n  - id: box\n    name: Box 3\n' }] }));
  expect(write).toBeLessThanOrEqual(BUDGETS.write);
  expect((await t.ctx.db.query<{ n: number }>('select count(*)::int as n from standard_editions'))[0]!.n).toBe(before);
});

test('a build that finds every standard as it stands writes no edition, not even one that waits for its steward', async () => {
  const editions = () => t.ctx.db.query<{ scope: string; version: number; state: string; built_at: Date }>('select scope, version, state, built_at from standard_editions order by scope, version');
  const before = await editions();
  expect(before.some((e) => e.state === 'pending')).toBe(true);
  expect(await rebuildNow(t.ctx, 'default', 'probe')).toEqual([]);
  expect(await editions()).toEqual(before);
});
