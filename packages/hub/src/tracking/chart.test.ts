/** Charting a foggy outcome (VAN-0007): from its page, its owner hands it to their agents to plan, adds an unknown it waits on, and answers one; the agent reads the hand-off in its queue. */
import { describe, expect, test } from 'bun:test';
import { itemPage, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { CHART_NOTE } from '../web/item-tree.ts';
import { itemOutline, itemPart } from '../text/items.ts';
import { queue, queueText } from './queue.ts';
import { link, put } from './write.ts';
import { claim, finish } from './work.ts';


const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n',
  'title: Shop unknowns\nkind: { prefix: UNK, name: Shop unknowns, base: unknown }\nviews: []\n',
];

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'PLAN', title: 'Orders reach the warehouse the same day', owner: 'me', body: 'Nobody knows yet how the warehouse takes orders.' }, 'o1');
  const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const agent: Principal = { ...p, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' };
  return { ada, agent, p, ws };
});

async function seeded() {
  const t = await base();
  const { ada, agent, p, ws } = t.made;
  const page = () => itemPage(t, `/w/${ws.slug}/work/ADA-1`, ada.headers);
  const send = (path: string, body: unknown, key: string) => t.json(path, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
  return { t, p, ada, ws, page, send, agent };
}

describe('a foggy initiative', () => {
  test('Plan this hands it to its owner\'s agents with the chart note, which the queue carries to the next run', async () => {
    const { t, page, send, agent } = await seeded();
    // Plan this sends its batch to the batch verb.
    const r = await send('/api/v1/items/batch', (await page()).chart, 'b1');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('refused');
    const text = queueText(await queue(t.ctx, agent, {}));
    expect(text).toContain('ADA-1');
    expect(text).toContain(`for the next run: ${CHART_NOTE}`);
  });

  test('its page answers an open unknown it waits on, on its frontier, through the one move', async () => {
    const { t, p, ws, page, send } = await seeded();
    await put(t.ctx, p, { kind: 'UNK', title: 'How does the warehouse take orders', owner: 'me', labels: { by: 'talk' } }, 'u1');
    await link(t.ctx, p, 'ADA-1', { rel: 'waits-on', target: 'ADA-2' }, 'l1');
    // Its agent reads the same frontier before it has a part.
    expect(await itemOutline(t.ctx, p, 'ADA-1')).toContain('#frontier');
    expect(await itemPart(t.ctx, p, 'ADA-1', 'frontier')).toContain('ADA-2');
    const m = await page();
    const answers = (x: typeof m) => (x.frontier?.groups ?? []).flatMap((g) => g.rows).filter((r) => r.answer).map((r) => [r.key, r.answer]);
    expect(answers(m)).toEqual([['ADA-2', 'answered']]);
    expect(m.unknown?.address).toBe(`${ws.slug}/shop-unknowns`);
    expect((await send('/api/v1/items/ADA-2/move', { to: 'answered', note: 'By a nightly file, the warehouse lead said.' }, 'a1')).status).toBe(200);
    expect(answers(await page())).toEqual([]);
  });

  test('a reader who does not own it sees no Plan this', async () => {
    const { t, p, ada, page } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Nobody owns this initiative yet', owner: null }, 'o2');
    const slug = (await t.ctx.db.query<{ slug: string }>('select w.slug from workspaces w join items i on i.workspace_id = w.id where i.key = $1', ['ADA-2']))[0]!.slug;
    expect((await itemPage(t, `/w/${slug}/work/ADA-2`, ada.headers)).chart).toBeUndefined();
    expect((await page()).chart).toBeDefined();
  });
});
