/** Find across the hub: what it looks in, whose it never looks in, and the call it names for the rest (VAN-5008). */
import { expect, test } from 'bun:test';
import { SAMPLE_YAML, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { put } from '../tracking/write.ts';
import { FIND_PAGE } from './items.ts';
import { sentenceAt } from './find.ts';

const RECORD = `---
title: Apps sign in through one identity provider
status: accepted
category: 2
decided: 2026-11-01
deciders: [maintainers@example.com]
said: [decide it as written]
---

## Context

Each app kept its own accounts.

## Decision

Every app signs in through the one identity provider. Apps sign in with a short lived token.

## Consequences

One place to turn an account off.
`;

// The index learns a page's words when the worker draws it; a description gives the index the words here.
const WITH_PAGE = `${SAMPLE_YAML.replace('description: Takes orders', 'description: Apps sign in before they buy')}  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
`;

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A shared space with a record, a page, and one more item than a page of find holds; ada and grace each keep a page of their own. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const a = await agent(t, ada.headers);
  await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
  await a.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'platform', prefix: 'PLAT', name: 'Platform decisions' } });
  await a.call('vantage_write', { writes: [{ address: 'PLAT', text: RECORD }, { address: 'platform/shop', text: WITH_PAGE }, { address: 'platform/shop/pages/guide.md', text: '# Guide\n\nApps sign in before they call the Shop API.\n' }, { address: 'platform/shop-work', text: WORK }] });
  const saved = await a.call('vantage_write', { writes: [{ address: '~/scratch', text: WITH_PAGE }, { address: '~/scratch/pages/guide.md', text: '# Scratch\n\nApps sign in idea.\n' }] });
  const g = await agent(t, grace.headers);
  const theirs = await g.call('vantage_write', { writes: [{ address: '~/notes', text: WITH_PAGE }, { address: '~/notes/pages/guide.md', text: '# Notes\n\nApps sign in from grace.\n' }] });
  const own = (text: string, name: string): string => new RegExp(`saved (\\S+)/${name} version`).exec(text)![1]!;
  // Even granted grace's personal space, ada's search across the hub never looks there.
  await t.json(`/api/v1/workspaces/${own(theirs, 'notes')}/grants`, { method: 'POST', body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: ada.principal.userId }), headers: grace.headers });
  for (let i = 0; i <= FIND_PAGE; i++) await put(t.ctx, ada.principal, { kind: 'SW', title: i === FIND_PAGE ? 'Cache the Prices' : `Stock the till ${i}` }, `p${i}`);
  return { ada: ada.headers, grace: grace.headers, mine: own(saved, 'scratch'), theirs: own(theirs, 'notes') };
});

test("a find across the hub reads a record, a page, and an item, the caller's own space last, and never another person's space", async () => {
  const t = await shop();
  const { mine, theirs } = t.made;
  const a = await agent(t, t.made.ada);
  const found = (await a.call('vantage_find', { query: 'apps sign in' })).split('\n');
  const at = (start: string): number => found.findIndex((l) => l.startsWith(start));
  expect(found).toContain('[PLAT-2001 (Apps sign in through one identity provider)](http://hub.test/w/platform/decisions/PLAT-2001)');
  expect(found).toContain('platform/shop/pages/guide.md:3: Apps sign in before they call the Shop API.');
  expect(at('PLAT-2001:')).toBeGreaterThan(0);
  expect(at('platform/shop/pages/guide.md:')).toBeGreaterThan(at('PLAT-2001:'));
  expect(at(`${mine}/scratch/pages/guide.md:`)).toBeGreaterThan(at('platform/shop/pages/guide.md:'));
  expect(found.join('\n')).not.toContain(theirs);
  expect(await (await agent(t, t.made.grace)).call('vantage_find', { query: 'apps sign in' })).not.toContain(`${mine}/`);
  expect(await a.call('vantage_find', { query: 'cache prices' })).toContain('[SW-61 (Cache the Prices)]');
  // A miss answers counts and the call that reads more, never loose lines.
  const missed = await a.call('vantage_find', { query: 'how do apps sign in' });
  expect(missed).not.toMatch(/:\d+: /);
  expect(missed.split('\n').at(-1)).toBe('more: vantage_outline PLAT-2001 and read a part, or vantage_find fewer words in: PLAT-2001');
});

test('a pattern reads one page of a kind and names the page that opens the next; a pattern with no place or no such kind is refused', async () => {
  const t = await shop();
  const a = await agent(t, t.made.ada);
  const kind = 'platform/work/shop-work';
  // The kind reads newest first: the last item made is on the first page, the first one made on the next.
  const first = await a.call('vantage_find', { query: 'prices|till 0$', regex: true, in: kind });
  const next = /more: vantage_find in: (\S+)/.exec(first)?.[1];
  expect(next).toBe(`${kind}#page-2`);
  expect(first).toContain('Cache the Prices');
  const second = await a.call('vantage_find', { query: 'prices|till 0$', regex: true, in: next! });
  expect(second).toContain(`items ${FIND_PAGE + 1}-${FIND_PAGE + 1} of ${FIND_PAGE + 1}`);
  expect(second).toContain('Stock the till 0');
  // An agent writes (?i) as other engines take it; matchCase is the hub's own switch.
  expect(await a.call('vantage_find', { query: '(?i)PRICES', regex: true, in: kind })).toContain('Cache the Prices');
  expect(await a.call('vantage_find', { query: 'prices', regex: true, matchCase: true, in: kind })).not.toContain('Cache the Prices');
  expect(await a.call('vantage_find', { query: 'cache|stock', regex: true, in: 'platform' })).toContain(`more: vantage_find in: one of ${kind}`);
  expect((await a.attempt('vantage_find', { query: 'cache', in: 'platform/work/requests' })).text).toContain('no kind platform/requests');
  expect((await a.attempt('vantage_find', { query: '\\d+', regex: true })).text).toContain('a pattern with no word of three letters needs a place to look');
});

test('a hit in wrapped prose answers its sentence whole, and never joins front matter, a heading, or the next bullet', () => {
  const record = ['---', 'title: Patches', 'status: accepted', '---', '', '- That match is the guard, so a patch needs no read first', '  and no version.', '- Every write passes the strict save.'];
  expect(sentenceAt(record, 5, true)).toBe('- That match is the guard, so a patch needs no read first and no version.');
  expect(sentenceAt(record, 7, true)).toBe('- Every write passes the strict save.');
  expect(sentenceAt(record, 1, true)).toBe('title: Patches');
  expect(sentenceAt(['views:', '  context:'], 0, false)).toBe('views:');
});
