/** Charting a foggy outcome (VAN-0007): from its page, its owner hands it to their agents to plan, adds an unknown it waits on, and answers one; the agent reads the hand-off in its queue. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { CHART_NOTE } from '../web/item-tree.ts';
import { itemOutline, itemPart } from '../text/items.ts';
import { queue, queueText } from './queue.ts';
import { link, put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n',
  'title: Shop unknowns\nkind: { prefix: UNK, name: Shop unknowns, base: unknown }\nviews: []\n',
];

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'PLAN', title: 'Orders reach the warehouse the same day', owner: 'me', body: 'Nobody knows yet how the warehouse takes orders.' }, 'o1');
  const page = async () => (await t.app.request(`/w/${ws.slug}/work/PLAN-1`, { headers: ada.headers })).text();
  const send = (path: string, body: unknown, key: string) => t.json(path, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
  const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const agent: Principal = { ...p, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' };
  return { t, p, ada, page, send, agent };
}

/** The JSON a button on the page sends, as the page's script reads it. */
function buttonBody(html: string, label: string): { url: string; body: unknown } {
  const m = new RegExp(`data-work="([^"]+)" data-body="([^"]+)"[^>]*>[^<]*(?:<svg[\\s\\S]*?</svg>)?${label}<`).exec(html);
  if (!m) throw new Error(`no ${label} button`);
  const unescape = (x: string) => x.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { url: unescape(m[1]!), body: JSON.parse(unescape(m[2]!)) };
}

describe('a foggy outcome', () => {
  test('Plan this hands it to its owner\'s agents with the chart note, which the queue carries to the next run', async () => {
    const { t, page, send, agent } = await world();
    const press = buttonBody(await page(), 'Plan this');
    expect(press.url).toBe('/api/v1/items/batch');
    const r = await send(press.url, press.body, 'b1');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('refused');
    const text = queueText(await queue(t.ctx, agent, {}));
    expect(text).toContain('PLAN-1');
    expect(text).toContain(`for the next run: ${CHART_NOTE}`);
  });

  test('its page answers an open unknown it waits on, on its frontier, through the one move', async () => {
    const { t, p, page, send } = await world();
    await put(t.ctx, p, { kind: 'UNK', title: 'How does the warehouse take orders', owner: 'me', labels: { by: 'talk' } }, 'u1');
    await link(t.ctx, p, 'PLAN-1', { rel: 'waits-on', target: 'UNK-1' }, 'l1');
    // Its agent reads the same frontier before it has a part.
    expect(await itemOutline(t.ctx, p, 'PLAN-1')).toContain('#frontier');
    expect(await itemPart(t.ctx, p, 'PLAN-1', 'frontier')).toContain('UNK-1');
    const html = await page();
    expect(html).toContain('id="frontier"');
    expect(html).toContain('<form class="work-move cs-note" data-api="/api/v1/items/UNK-1/move" data-to="answered">');
    expect(html).toContain('<form class="work-unknown" data-item="PLAN-1" data-kind="UNK">');
    expect((await send('/api/v1/items/UNK-1/move', { to: 'answered', note: 'By a nightly file, the warehouse lead said.' }, 'a1')).status).toBe(200);
    expect(await page()).not.toContain('data-api="/api/v1/items/UNK-1/move"');
  });

  test('a reader who does not own it sees no Plan this', async () => {
    const { t } = await world();
    const ben = await t.bearer('ben');
    const slug = (await t.ctx.db.query<{ slug: string }>('select w.slug from workspaces w join items i on i.workspace_id = w.id where i.key = $1', ['PLAN-1']))[0]!.slug;
    const html = await (await t.app.request(`/w/${slug}/work/PLAN-1`, { headers: ben.headers })).text();
    expect(html).not.toContain('Plan this');
  });
});
