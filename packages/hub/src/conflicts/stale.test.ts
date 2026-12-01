/** Stale references (VAN-3072): filed on a record write by plain code, each with its fix ready to accept, and ended once the record no longer says it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { runDetectors } from '../insights/run.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';

const BASE = { category: 3, deciders: ['The maintainers'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

describe('stale references', () => {
  test('a citation of a superseded record and a retired name are filed with their fix, and end once fixed', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const bot = await agent(t, ada.headers);
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Insights\nkind: { prefix: INS, name: Insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
    expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
    const write = async (title: string, decision: string, decidedOn: string, extra: Record<string, unknown> = {}): Promise<Decision> => {
      const r = await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title, decision, decidedOn, ...extra }) });
      expect(r.status).toBe(201);
      return r.body['decision'] as Decision;
    };
    await write('The queue offers roles', 'An agent picks up what a role may hold.', '2026-10-01');
    await write('Members say who', 'A move names its people with `people: true`.', '2026-10-02');
    const next = await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title: 'The queue offers delegated work', decision: 'An agent picks up delegated work.', decidedOn: '2026-11-01' }) });
    expect(next.status).toBe(201);
    await write('Who moves', 'A move names who may make it.', '2026-11-02', { retires: [{ name: '`people: true`', use: '`who: [people]`' }] });
    await write('Claims expire', 'A claim follows the queue of ARC-3001.', '2026-11-03', { related: ['ARC-3001'] });

    const { raised } = await runDetectors(t.ctx, ada.principal.orgId, 'event');
    const items = await Promise.all(raised.map(async (key) => (await findItem(t.ctx, ada.principal, key)).item));
    const byTitle = new Map(items.map((i) => [i.title, i]));
    expect([...byTitle.keys()].sort()).toEqual(['ARC-3002 still says `people: true`, which ARC-3004 retired', 'ARC-3005 cites ARC-3001, which ARC-3003 superseded']);
    const cites = byTitle.get('ARC-3005 cites ARC-3001, which ARC-3003 superseded')!;
    const body = await bodyOf(t.ctx, cites);
    expect(body).toContain('## Fix');
    expect(body).toContain('{"edits":[{"address":"ARC-3005","old":"ARC-3001","new":"ARC-3003","all":true}]}');

    // Accepting the fix is the one edit it names; the next run ends the insight by itself.
    expect(await bot.call('vantage_patch', { edits: [{ address: 'ARC-3005', old: 'ARC-3001', new: 'ARC-3003', all: true }] })).toContain('saved ARC-3005');
    await runDetectors(t.ctx, ada.principal.orgId, 'event');
    expect((await findItem(t.ctx, ada.principal, cites.key)).item.class).toBe('done');
    expect((await findItem(t.ctx, ada.principal, byTitle.get('ARC-3002 still says `people: true`, which ARC-3004 retired')!.key)).item.class).toBe('not-started');
    await t.ctx.db.close();
  }, 30_000);
});
