/**
 * A stack as a person looks it up, over HTTP and on the page: the caller's
 * own, their chief of staff's, a builder's, and, for an admin alone, a
 * role's; each layer with who sets it, and one that is owed in its place.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { fakeShed } from '../toolshed/testing.ts';
import { readsMeter, sproutReadsModel } from '../web/your-sprout.ts';
import { stackAsked, stackPicks } from './stack-see.ts';

const SHED = fakeShed([
  { name: 'technology', unit: 'Technology', layer: 'technology', persona: 'engineer' },
  { name: 'leaders', under: 'technology', layer: 'leaders', people: ['lee@example.com'] },
  { name: 'platform', under: 'technology', unit: 'Platform', layer: 'platform', people: ['lee@example.com'], builders: [{ name: 'platform-builder', template: 'builder' }] },
]);

interface Said {
  readonly parts: readonly { readonly layer: string; readonly name: string }[];
  readonly missing: readonly string[];
}

describe('looking up what an agent reads', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let lee: Awaited<ReturnType<TestApp['bearer']>>;
  beforeAll(async () => {
    t = await bare(SHED.hub);
    ada = await t.bearer('ada', { admin: true });
    lee = await t.bearer('lee');
    await (await agent(t, lee.headers)).call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'The Shop', slug: 'shop' } });
    await (await agent(t, ada.headers)).call('vantage_write', { writes: [['', 'Be plain.'], ['/persona/engineer', 'Speak as to an engineer.'], ['/domain/technology', 'Test first.'], ['/domain/platform', 'Plan first.']].map(([at, text]) => ({ address: `instructions${at}`, text })) });
    await (await agent(t, lee.headers)).call('vantage_write', { writes: [{ address: 'instructions/shop', text: 'Call orders tickets.' }] });
  });
  afterAll(async () => {
    SHED.stop();
    await t.ctx.db.close();
  });
  const ask = async (headers: Record<string, string>, query: string) => t.json(`/api/v1/me/stack${query}`, { headers });
  const names = (body: unknown): string[] => (body as Said).parts.map((x) => `${x.layer} ${x.name}`);

  test('their own, their chief of staff, and a builder, each where they ask', async () => {
    const own = await ask(lee.headers, '?space=shop');
    expect(names(own.body)).toEqual([expect.stringMatching(/^estate /), 'persona engineer', 'domain technology', 'domain platform', 'space shop']);
    expect((own.body as unknown as Said).missing).toEqual(['leaders']);
    expect(names((await ask(lee.headers, '?who=chief')).body).at(-1)).toBe('role chief-of-staff');
    expect(names((await ask(lee.headers, '?who=builder:platform-builder&space=shop')).body).slice(1)).toEqual(['persona engineer', 'domain technology', 'domain platform', 'space shop']);
  });

  test('a role is an admin\'s to see, and a name nobody has is not found', async () => {
    expect(names((await ask(ada.headers, '?who=role:leaders')).body).slice(1)).toEqual(['persona engineer', 'domain technology']);
    expect((await ask(lee.headers, '?who=role:leaders')).status).toBe(403);
    expect((await ask(lee.headers, '?who=builder:nobody')).status).toBe(404);
    expect((await ask(ada.headers, '?who=role:nobody')).status).toBe(404);
    expect((await ask(lee.headers, '?who=everyone')).status).toBe(400);
  });

  test('the page lists the builders for all and the roles for an admin, and shows a layer that is owed in its place', async () => {
    const [hers, picks] = await Promise.all([stackPicks(t.ctx, ada.principal), stackPicks(t.ctx, lee.principal)]);
    expect(picks.who.map((x) => x.label)).toEqual(['You', 'Your chief of staff', 'platform-builder']);
    expect(hers.who.filter((x) => x.group === 'Roles').map((x) => x.label)).toEqual(['technology', 'leaders', 'platform']);
    expect(picks.at).toContainEqual({ value: 'shop', label: 'The Shop' });
    const stack = await stackAsked(t.ctx, lee.principal, '', 'shop');
    const rows = sproutReadsModel(stack, readsMeter(stack, 44_000), { who: '', at: 'shop', picks }).parts;
    expect(rows.slice(1).map((r) => [r.title, r.by, r.text === ''])).toEqual([
      ['Style: engineer', "Set by the organization's admins, version 1", false],
      ['technology', 'Handed out with your tools, version 1', false],
      ['leaders', 'Handed out with your tools', true],
      ['platform', 'Handed out with your tools, version 1', false],
      ['Space: The Shop', "Set by the space's owner, version 1", false],
    ]);
  });

  test("the names a shed may use: layers that hold words, personas, and the chart's units", async () => {
    const kept = await t.json('/api/v1/scopes', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ source: 'hub', scopes: [{ id: 'fin', name: 'Finance', kind: 'department' }, { id: 'tech', name: 'Technology', kind: 'division', parent: 'fin' }] }) });
    expect(kept.status).toBe(200);
    const r = await t.json('/api/v1/stack/words', { headers: ada.headers });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ layers: ['platform', 'technology'], personas: expect.arrayContaining(['engineer']), units: { Finance: {}, Technology: { under: 'Finance' } } });
  });
});
