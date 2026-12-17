/** Stale references (VAN-3072): filed on a record write by plain code, each with its fix ready to accept, and ended once the record no longer says it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { runDetectors } from '../insights/run.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';
import type { Facts } from '../insights/detector.ts';
import { raiseFindings } from '../insights/raise.ts';
import { staleReference } from '../insights/detectors/stale-reference.ts';

const EMPTY: Facts = { today: '2026-12-01', ticketWaits: [], runs: [], spend: [], cameBack: [], waits: [], milestones: [], underWay: [], departures: [], lostStewards: [], stale: [], doubles: [], unused: [], sizes: [], estimates: [], cardMisses: [], health: { roadmaps: [], seamless: [] } };
const BASE = { category: 3, deciders: ['maintainers@example.com'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

/** A hub with an insight kind and the registry ARC, and a way to write an accepted record to it. */
const arc = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Insights\nkind: { prefix: INS, name: Insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
  return {};
});

async function seeded() {
  const t = await arc();
  const ada = await t.bearer('ada');
  const write = async (title: string, decision: string, decidedOn: string, extra: Record<string, unknown> = {}): Promise<Decision> => {
    const r = await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title, decision, decidedOn, ...extra }) });
    expect(r.status).toBe(201);
    return r.body['decision'] as Decision;
  };
  return { t, ada, write };
}

describe('stale references', () => {
  test('a citation of a superseded record and a retired name are fixed by the hub, and each card ends as news', async () => {
    const { t, ada, write } = await seeded();
    const bot = await agent(t, ada.headers);
    await write('The queue offers roles', 'An agent picks up what a role may hold.', '2026-10-01');
    await write('Members say who', 'A move names its people with `people: true`.', '2026-10-02');
    const next = await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title: 'The queue offers delegated work', decision: 'An agent picks up delegated work.', decidedOn: '2026-11-01' }) });
    expect(next.status).toBe(201);
    await write('Who moves', 'A move names who may make it.', '2026-11-02', { retires: [{ name: '`people: true`', use: '`who: [people]`' }] });
    await write('Claims expire', 'A claim follows the queue of ARC-3001.', '2026-11-03');

    const { raised } = await runDetectors(t.ctx, ada.principal.orgId, 'event');
    const items = await Promise.all(raised.map(async (key) => (await findItem(t.ctx, ada.principal, key)).item));
    const byTitle = new Map(items.map((i) => [i.title, i]));
    expect([...byTitle.keys()].sort()).toEqual(['"Claims expire" still points to "The queue offers roles", which "The queue offers delegated work" replaced', '"Members say who" still says `people: true`, which "Who moves" retired']);
    // Each fix is one exact edit, so the hub made it itself and each card ended as news (VAN-3195).
    for (const card of items) expect((await findItem(t.ctx, ada.principal, card.key)).item.class).toBe('done');
    const cites = byTitle.get('"Claims expire" still points to "The queue offers roles", which "The queue offers delegated work" replaced')!;
    expect(await bodyOf(t.ctx, cites)).toContain('To undo it, write ARC-3001 again where it now says ARC-3003.');
    expect(await bot.call('vantage_read', { addresses: ['ARC-3005#decision'] })).toContain('A claim follows the queue of ARC-3003.');
    expect(await bot.call('vantage_read', { addresses: ['ARC-3002#decision'] })).toContain('A move names its people with `who: [people]`.');
  }, 30_000);

  test('the record that replaced it, and one that names it on purpose, are never flagged; a card raised wrongly ends on the next run', async () => {
    const { t, ada, write } = await seeded();
    const orgId = ada.principal.orgId;
    await write('The queue offers roles', 'An agent picks up what a role may hold.', '2026-10-01');
    await write('Roles are kept short', 'ARC-3001 offers roles; this keeps their list short.', '2026-10-02', { amends: ['ARC-3001'] });
    await write('Queues are read whole', 'The queue of ARC-3001 is read whole.', '2026-10-03', { related: ['ARC-3001'] });
    await write('Claims expire', 'A claim follows the queue of ARC-3001.', '2026-10-04');
    const next = await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title: 'The queue offers delegated work', decision: 'An agent picks up delegated work, where ARC-3001 offered roles.', decidedOn: '2026-11-01' }) });
    expect(next.status).toBe(201);

    const { raised } = await runDetectors(t.ctx, orgId, 'event');
    const titles = await Promise.all(raised.map(async (key) => (await findItem(t.ctx, ada.principal, key)).item.title));
    expect(titles).toEqual(['"Claims expire" still points to "The queue offers roles", which "The queue offers delegated work" replaced']);

    // A card an older detector raised about the record that did the replacing ends by itself.
    const wrong = { record: 'ARC-3005', recordId: '', scope: null, why: 'superseded' as const, cited: 'ARC-3001', by: 'ARC-3005', use: 'ARC-3005', where: 'decision' };
    const [key] = await raiseFindings(t.ctx, orgId, staleReference, staleReference.detect({ ...EMPTY, stale: [wrong] }), 'event');
    expect((await findItem(t.ctx, ada.principal, key!)).item.class).toBe('not-started');
    await runDetectors(t.ctx, orgId, 'event');
    const ended = await findItem(t.ctx, ada.principal, key!);
    expect(ended.item.class).toBe('done');
    expect(ended.item.state).toBe('acted');
  }, 30_000);
});
