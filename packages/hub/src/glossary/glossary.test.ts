/** A glossary: terms at a scope, read up the tree nearest first, linked, guarded by their steward, and offered to the catalog (VAN-3099). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { inventoryOf } from '../catalog/inventory.ts';
import { chainOf, termScope } from './reach.ts';
import { sameTexts, undefinedWords } from '../insights/page-facts.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
  - id: estimating
    name: Estimating
    kind: department
    parent: acme
  - id: bids
    name: Bids
    kind: program
    parent: acme
workspaces:
  words: acme
  estimating: { owner: estimating, program: bids }
`;

const glossaryYaml = (title: string, scope = 'true') => `title: ${title}
views:
  - id: words
    kind: doc
    title: ${title}
    glossary: ${scope}
    file: pages/words.md
`;

const ACME = `## Cost Plus

Any price above cost.

Other names: CP

## Margin

What is left after cost.
`;

const ESTIMATING = `## Cost Plus {#cost-plus}

The job's cost and a fixed markup.

- **Other names:** CP
- **Steward:** Ada (ada@example.com)

## Burden Rate

Status: not yet defined
Steward: bob@example.com

It covers benefits.
`;

/** The scope tree, and Bob's Words and Estimating spaces, each with its glossary. */
const glossaries = world(async (t) => {
  const admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
  const bob = await agent(t, (await t.bearer('bob')).headers);
  for (const name of ['Words', 'Estimating']) await bob.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  await bob.call('vantage_write', {
    writes: [
      { address: 'words/glossary', text: glossaryYaml('Acme Words') },
      { address: 'words/glossary/pages/words.md', text: ACME },
    ],
  });
  await bob.call('vantage_write', {
    writes: [
      { address: 'estimating/glossary', text: glossaryYaml('Estimating Words') },
      { address: 'estimating/glossary/pages/words.md', text: ESTIMATING },
    ],
  });
  return {};
});

/** The tests share one hub, in order: the catalog reads what the steward's patch wrote. */
describe('a glossary at a scope', () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let bobHeaders: Record<string, string>;
  beforeAll(async () => {
    t = await glossaries();
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
    bobHeaders = (await t.bearer('bob')).headers;
    bob = await agent(t, bobHeaders);
  });

  test('the outline lists the terms that reach a space, nearest scope first', async () => {
    const o = await bob.call('vantage_outline', { address: 'glossary/estimating' });
    expect(o).toContain('glossary/estimating: 4 terms reach estimating');
    expect(o.indexOf('Estimating (department):')).toBeGreaterThan(-1);
    expect(o.indexOf('Estimating (department):')).toBeLessThan(o.indexOf('Acme (organization):'));
    expect(o).toContain('Burden Rate  at Estimating (department)  not yet defined  steward bob@example.com  estimating/glossary/pages/words.md#burden-rate');
  });

  test('a word reads the nearest definition first, then the others; a wider space sees only its own', async () => {
    const near = await bob.call('vantage_read', { addresses: ['glossary/estimating#CP'] });
    expect(near.indexOf("The job's cost")).toBeGreaterThan(-1);
    expect(near.indexOf("The job's cost")).toBeLessThan(near.indexOf('Any price above cost'));
    expect(near).toContain('Also defined at 1 other scope');
    const wide = await bob.call('vantage_read', { addresses: ['glossary/words#cost plus'] });
    expect(wide).toContain('Any price above cost');
    expect(wide).not.toContain("The job's cost");
    expect(await bob.call('vantage_read', { addresses: ['glossary/words#nothing'] })).toContain('No term you may see answers to "nothing"');
    // Find looks through the glossary as it reaches a space.
    expect(await bob.call('vantage_find', { query: 'fixed markup', in: 'glossary/estimating' })).toContain('fixed markup');
  });

  test('a term key links the nearest term from the space it is read in, with its definition on hover', async () => {
    const r = await t.json('/api/v1/links?keys=term:cp,term:margin,term:nothing&at=estimating', { headers: bobHeaders });
    const links = r.body['links'] as Record<string, { url: string; title: string }>;
    expect(links['term:cp']!.url).toEndWith('/w/estimating/glossary#words/cost-plus');
    expect(links['term:cp']!.title).toBe("Cost Plus: The job's cost and a fixed markup.");
    expect(links['term:margin']!.url).toEndWith('/w/words/glossary#words/margin');
    expect(links['term:nothing']).toBeUndefined();
  });

  test("only a term's steward or a Platform admin changes a stewarded term", async () => {
    const refused = await bob.attempt('vantage_patch', { edits: [{ address: 'estimating/glossary/pages/words.md', old: 'a fixed markup', new: 'a set markup' }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("only a term's steward or a Platform admin changes a stewarded term");
    expect(refused.text).toContain('Cost Plus (changed; its steward is ada@example.com)');
    await bob.call('vantage_patch', { edits: [{ address: 'estimating/glossary/pages/words.md', old: 'It covers benefits.', new: 'It covers benefits and payroll tax.' }] });
    await admin.call('vantage_patch', { edits: [{ address: 'estimating/glossary/pages/words.md', old: 'a fixed markup', new: 'a set markup' }] });
    expect(await bob.call('vantage_read', { addresses: ['glossary/estimating#cost-plus'] })).toContain("The job's cost and a set markup.");
  });

  test('a space hears of the acronyms its pages use that no glossary reaching it defines, and of two pages that say the same thing', async () => {
    const body = `## Bids\n\nEvery bid is CP, and the EAC goes with it. The XQZ desk reads each one before it leaves, and sends it back with a note when the price is wrong.\n`;
    for (const [slug, title] of [['bids', 'Bids'], ['more-bids', 'More bids']] as const)
      await bob.call('vantage_write', { writes: [{ address: `estimating/${slug}`, text: `title: ${title}\nviews:\n  - id: ${slug}\n    kind: doc\n    title: ${title}\n    file: pages/${slug}.md\n` }, { address: `estimating/${slug}/pages/${slug}.md`, text: body }] });
    const org = (await t.ctx.db.query<{ id: string }>('select id from orgs limit 1'))[0]!.id;
    const mine = (await undefinedWords(t.ctx.db, org)).find((s) => s.workspace === 'estimating')!;
    expect(mine.words.map((w) => w.word)).toEqual(['EAC', 'XQZ']);
    expect(mine.words[0]!.pages.map((x) => x.address)).toEqual(['estimating/bids/pages/bids.md', 'estimating/more-bids/pages/more-bids.md']);
    expect((await sameTexts(t.ctx.db, org)).map((s) => s.groups.map((g) => g.map((x) => x.title)))).toEqual([[['Bids', 'More bids']]]);
  });

  test('each term is offered to the catalog with its definition and scope', async () => {
    const org = (await t.ctx.db.query<{ id: string }>('select id from orgs limit 1'))[0]!.id;
    const terms = (await inventoryOf(t.ctx.db, org, 'https://hub')).filter((e) => e.blueprint === 'vantage_term');
    const burden = terms.find((e) => e.title === 'Burden Rate')!;
    expect(burden.fields).toMatchObject({ scope: 'estimating', defined: false, steward: 'bob@example.com', status: 'not yet defined' });
    expect(String(burden.fields['definition'])).toContain('payroll tax');
    expect(terms).toHaveLength(4);
  });
});

describe('the scopes that reach a space', () => {
  const tree = new Map([
    ['acme', { id: 'acme', name: 'Acme', kind: 'organization', parent: null }],
    ['estimating', { id: 'estimating', name: 'Estimating', kind: 'department', parent: 'acme' }],
    ['bids', { id: 'bids', name: 'Bids', kind: 'program', parent: 'acme' }],
  ]);

  test('the space, its owner, its program, the owner above, the estate; a glossary\'s mode picks its terms\' scope', () => {
    expect(chainOf({ slug: 'est', scope: 'estimating', program: 'bids' }, tree)).toEqual(['workspace:est', 'estimating', 'bids', 'acme', 'estate']);
    expect(chainOf({ slug: 'loose', scope: null, program: null }, tree)).toEqual(['workspace:loose', 'estate']);
    // A glossary's mode picks its terms' scope.
    const ws = { slug: 'est', scope: 'estimating', program: 'bids' };
    expect(termScope('owner', ws)).toBe('estimating');
    expect(termScope('program', ws)).toBe('bids');
    expect(termScope('workspace', ws)).toBe('workspace:est');
    expect(termScope('program', { slug: 'x', scope: null, program: null })).toBe('estate');
  });
});
