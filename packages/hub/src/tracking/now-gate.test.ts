/** The gate into now (VAN-3164 point 5, ORC-0072): a new item lands in later, a move into now is its owner's yes, an agent proposes it, now holds a cap of outcomes, and a move out asks nobody. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { put } from './write.ts';
import { mine } from './mine.ts';
import { seenInUse } from './now-gate.ts';
import { acceptProposal } from './proposal-accept.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SR], now_limit: 2 }\nviews: []\n',
];
const COST = '## Why\n\nPrices are slow.\n\n## Seen in use\n\nA buyer waited 9 seconds for the price list on Monday.\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> =>
  run.then(
    () => {
      throw new Error('not refused');
    },
    (e: unknown) => e as HttpError,
  );

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-aaaa1111' };
  const kind = `${ws.slug}/shop-roadmap`;
  let n = 0;
  const file = (who: Principal, title: string, labels: Record<string, string> = {}, body = COST) => put(t.ctx, who, { kind, title, owner: 'me', labels, body }, `f${n++}`);
  const horizon = async (key: string) => (await findItem(t.ctx, p, key)).item.labels['horizon'];
  return { t, ada, p, session, file, horizon, kind };
}

describe('the gate into now', () => {
  test('a Seen in use section is read up to the next heading of its level', () => {
    expect(seenInUse(COST)).toBe('A buyer waited 9 seconds for the price list on Monday.');
    expect(seenInUse('## Seen in use\n\n## Done when\n\n- it is fast\n')).toBe('');
    expect(seenInUse('## Why\n\nIt would be nice.\n')).toBe('');
  });

  test('a new roadmap item lands in later unless it carries a Seen in use section', async () => {
    const w = await world();
    const bare = await w.file(w.p, 'Cache the prices', { horizon: 'next' }, '## Why\n\nIt would be faster.\n');
    expect(bare.line).toContain('it lands in later');
    expect(await w.horizon(bare.key)).toBe('later');
    const costed = await w.file(w.p, 'Show the prices', { horizon: 'next' });
    expect(await w.horizon(costed.key)).toBe('next');
    // A part carries its outcome's cost, and lands where it is put.
    const part = await put(w.t.ctx, w.p, { kind: w.kind, title: 'Warm the cache', owner: 'me', parent: costed.key, labels: { horizon: 'next' } }, 'part');
    expect(await w.horizon(part.key)).toBe('next');
  });

  test('an agent moves an item into now only by proposing it, and the move waits on the owner until one press says yes', async () => {
    const w = await world();
    const item = (await w.file(w.p, 'Cache the prices', { horizon: 'next' })).key;
    const asked = await put(w.t.ctx, w.session, { item, labels: { horizon: 'now' } }, 'ask');
    expect(asked.line).toContain(`${item} waits for its owner's yes to go into now`);
    expect(await w.horizon(item)).toBe('next');
    // Asked again, it names the proposal that already waits.
    expect((await put(w.t.ctx, w.session, { item, labels: { horizon: 'now' } }, 'ask-2')).line).toContain('already waits');
    // The owner's Desk holds one card for it.
    const desk = await mine(w.t.ctx, w.p);
    const props = desk.waiting.rows.filter((r) => r.title === `Move ${item} into now`);
    expect(props.length).toBe(1);
    // One press accepts it, and the item is in now.
    const yes = await w.t.json(`/api/v1/items/${props[0]!.key}/move`, { method: 'POST', headers: { ...w.ada.headers, 'idempotency-key': 'yes' }, body: JSON.stringify({ accept: true }) });
    expect(yes.status).toBe(200);
    expect(await w.horizon(item)).toBe('now');
  });

  test('an agent never makes the move itself, nor files a new item into now', async () => {
    const w = await world();
    const filed = await put(w.t.ctx, w.session, { kind: w.kind, title: 'Cache the prices', owner: 'me', labels: { horizon: 'now' }, body: COST }, 'agent-file');
    expect(await w.horizon(filed.key)).toBe('next');
    expect(filed.line).toContain("waits for its owner's yes");
    // An agent may not accept the proposal either.
    const prop = (await mine(w.t.ctx, w.p)).waiting.rows.find((r) => r.title === `Move ${filed.key} into now`)!;
    const agentYes = await refusal(acceptProposal(w.t.ctx, w.session, await findItem(w.t.ctx, w.session, prop.key), { accept: true }, 'agent-yes'));
    expect(String(agentYes.message)).toContain('an agent never accepts');
  });

  test('the owner moves an item into now with one write, and only with a cost seen in use', async () => {
    const w = await world();
    const item = (await w.file(w.p, 'Cache the prices', { horizon: 'next' })).key;
    await put(w.t.ctx, w.p, { item, labels: { horizon: 'now' } }, 'own');
    expect(await w.horizon(item)).toBe('now');
    const bare = (await w.file(w.p, 'Show the prices', {}, '## Why\n\nNice to have.\n')).key;
    const no = await refusal(put(w.t.ctx, w.p, { item: bare, labels: { horizon: 'now' } }, 'bare'));
    expect(no.message).toContain('names no cost seen in use');
  });

  test("now holds at most the kind's number of top level outcomes, and a move past it waits and says why; a part never counts", async () => {
    const w = await world();
    const one = (await w.file(w.p, 'Cache the prices', { horizon: 'now' })).key;
    const two = (await w.file(w.p, 'Show the prices', { horizon: 'now' })).key;
    const three = (await w.file(w.p, 'Sell gift cards', { horizon: 'next' })).key;
    const full = await refusal(put(w.t.ctx, w.p, { item: three, labels: { horizon: 'now' } }, 'past'));
    expect(full.status).toBe(409);
    expect(full.message).toContain(`${three} waits: now holds 2 outcomes`);
    expect(full.message).toContain(`${one} (Cache the prices)`);
    // A part of an outcome in now goes in beside it.
    const part = (await put(w.t.ctx, w.p, { kind: w.kind, title: 'Warm the cache', owner: 'me', parent: one, labels: { horizon: 'now' }, body: COST }, 'part')).key;
    expect(await w.horizon(part)).toBe('now');
    // A move out asks nobody, even an agent's, and frees a place.
    await put(w.t.ctx, w.session, { item: two, labels: { horizon: 'next' } }, 'out');
    expect(await w.horizon(two)).toBe('next');
    await put(w.t.ctx, w.p, { item: three, labels: { horizon: 'now' } }, 'in');
    expect(await w.horizon(three)).toBe('now');
  });
});
