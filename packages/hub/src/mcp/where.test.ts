/**
 * A space's instructions as an agent's work first goes there (ORC-0080
 * point 7): once, with the answer that touched it, and again after a
 * compaction. The start hook's own call says the same for a repository.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { frame, readFrames } from '@vantage/mcp';
import { bare, type TestApp } from '../testing.ts';
import { agent, type Agent } from './testing.ts';
import { namedIn } from './where.ts';

const WORDS = 'Call orders tickets.';
const TOLD = '<space-instructions name="shop" version="1">';
const times = (text: string, part: string): number => text.split(part).length - 1;

describe("a space's instructions, as work goes there", () => {
  let t: TestApp;
  let lee: { headers: Record<string, string> };
  let owner: Agent;
  /** A session of Lee's of its own, by its run. */
  const session = (run: string): Promise<Agent> => agent(t, { ...lee.headers, 'x-vantage-run': run });
  const hook = async (path: string, run: string): Promise<string> => {
    const res = await t.app.request(`/api/v1/session/${path}`, { method: 'POST', headers: { ...lee.headers, 'x-vantage-run': run } });
    expect(res.status).toBe(200);
    return res.text();
  };
  const where = async (query: string, run: string): Promise<string> => frame(readFrames(await hook(`where?${query}`, run)), 'where') ?? '';
  const here = async (query: string, run: string): Promise<string> => frame(readFrames(await hook(`stack?${query}`, run)), 'session') ?? '';

  beforeAll(async () => {
    t = await bare();
    await t.bearer('ada', { admin: true });
    lee = await t.bearer('lee');
    owner = await agent(t, lee.headers);
    for (const [name, slug] of [['Shop', 'shop'], ['Billing', 'billing']] as const) await owner.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name, slug } });
    await owner.call('vantage_write', { writes: [{ address: 'instructions/shop', text: WORDS }, { address: 'instructions/billing', text: 'Round to cents.' }, { address: 'shop/tasks', text: 'title: Shop tasks\nkind: { prefix: TSK, name: Shop tasks, base: task }\nviews: []\n' }] });
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...lee.headers, 'idempotency-key': 'k1' }, body: JSON.stringify({ kind: 'TSK', title: 'Ship the order page' }) })).status).toBeLessThan(300);
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('come once with the first answer about a thing there, whatever names it, and never with a search of the hub', async () => {
    const s = await session('run-1');
    expect(await s.call('vantage_outline')).not.toContain(WORDS);
    expect(await s.call('vantage_find', { query: 'order page' })).not.toContain(WORDS);
    const first = await s.call('vantage_read', { addresses: ['TSK-1'] });
    expect(first).toContain('Ship the order page');
    expect(times(first, TOLD)).toBe(1);
    expect(await s.call('vantage_read', { addresses: ['TSK-1', 'shop/tasks'] })).not.toContain(TOLD);
    expect(await s.call('vantage_find', { query: 'order', in: 'shop' })).not.toContain(TOLD);
    // Another space brings its own, and that one alone.
    const other = await s.call('vantage_outline', { address: 'billing' });
    expect(other).toContain('Round to cents.');
    expect(other).not.toContain(TOLD);
    // A second session hears it for itself.
    expect(await (await session('run-2')).call('vantage_find', { query: 'order', in: 'shop' })).toContain(TOLD);
  });

  test('are not said again to a session that opened there, and come again after a compaction, once', async () => {
    expect(await here('space=shop&source=startup', 'run-3')).toContain(TOLD);
    const s = await session('run-3');
    expect(await s.call('vantage_read', { addresses: ['TSK-1'] })).not.toContain(TOLD);
    expect(await s.call('vantage_outline', { address: 'billing' })).toContain('Round to cents.');
    // A compaction runs the start hook again: where it works is said there, and what it heard along the way at the next touch.
    expect(await here('space=shop&source=compact', 'run-3')).toContain(TOLD);
    expect(await s.call('vantage_read', { addresses: ['TSK-1'] })).not.toContain(TOLD);
    expect(await s.call('vantage_outline', { address: 'billing' })).toContain('Round to cents.');
    expect(await s.call('vantage_outline', { address: 'billing' })).not.toContain('Round to cents.');
    // A session gone on with holds what it heard.
    expect(await here('space=shop&source=resume', 'run-3')).toBe('');
  });

  test("come with the hook for a repository, by its space, its registry, or an address, and not again by a tool's answer", async () => {
    expect(await where('space=shop', 'run-4')).toContain(TOLD);
    expect(await where('space=shop&address=TSK-1', 'run-4')).toBe('');
    expect(await (await session('run-4')).call('vantage_read', { addresses: ['TSK-1'] })).not.toContain(TOLD);
    expect(await where('address=TSK-1&address=billing', 'run-5')).toContain('Round to cents.');
  });

  test("a subagent hears each for itself, and what it heard is said to its session when the work comes back", async () => {
    await where('space=shop', 'run-6');
    const since = Math.floor(Date.now() / 1000) - 1;
    expect(await where('agent=a1&holds=1', 'run-6')).toContain(TOLD);
    expect(await where('agent=a1&space=shop', 'run-6')).toBe('');
    expect(await where('agent=a1&space=billing', 'run-6')).toContain('Round to cents.');
    await where(`agent=a1&left=${since}`, 'run-6');
    expect(await where('space=billing', 'run-6')).toContain('Round to cents.');
  });

  test("a person who may not open a space hears none of it, and a call that fails brings nothing", async () => {
    const cal = await t.bearer('cal');
    const s = await agent(t, { ...cal.headers, 'x-vantage-run': 'run-7' });
    expect((await s.attempt('vantage_read', { addresses: ['shop/tasks'] })).text).not.toContain(WORDS);
  });

  test('only the arguments that name a thing or a space count', () => {
    expect(namedIn('vantage_write', { writes: [{ address: 'shop/a', text: 'billing/b' }] })).toEqual(['shop/a']);
    expect(namedIn('vantage_find', { query: 'shop' })).toEqual([]);
    expect(namedIn('vantage_find', { query: 'x', in: 'shop' })).toEqual(['shop']);
    expect(namedIn('vantage_item', { actions: [{ item: 'TSK-1', note: 'see TSK-2' }] })).toEqual(['TSK-1']);
  });
});
