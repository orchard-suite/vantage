import { describe, expect, test } from 'bun:test';
import { world } from '../../testing.ts';
import { createAgent } from '../../auth/agents.ts';
import type { Principal } from '../../auth/principal.ts';
import { move, put } from '../../tracking/write.ts';
import { claim } from '../../tracking/work.ts';
import { windowOf } from '../read.ts';
import { itemsSource } from './items.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** Ada closed ADA-1, her agent closed ADA-2 for her, and she only started ADA-3. */
const worked = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  const runner: Principal = { ...ada.principal, agent: { id: agent.id, label: 'runner on box-1' }, surface: 'mcp', run: 'run-1' };
  for (const [i, title] of ['Show the sale price', 'Cache the prices', 'Tidy the cart'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'done', note: 'The sale price shows.' }, 'm1');
  await claim(t.ctx, runner, 'ADA-2', 60, 'c2');
  await move(t.ctx, runner, 'ADA-2', { to: 'done' }, 'm2');
  await move(t.ctx, ada.principal, 'ADA-3', { to: 'doing' }, 'm3');
  return { ws: ws.slug };
});

describe('the items source', () => {
  test("a person's day holds what they closed and what their agent closed for them, and nothing they only started", async () => {
    const t = await worked();
    const ada = await t.bearer('ada');
    const ws = { slug: t.made.ws };
    const bob = await t.bearer('bob');
    const day = await itemsSource.read(t.ctx, ada.principal, windowOf(), { reads: () => undefined });
    expect(day.activity.map((a) => [a.key, a.kind, a.byAgent ?? false, a.href])).toEqual([
      ['ADA-1', 'closed', false, `/w/${ws.slug}/work/ADA-1`],
      ['ADA-2', 'closed', true, `/w/${ws.slug}/work/ADA-2`],
    ]);
    expect((await itemsSource.read(t.ctx, bob.principal, windowOf(), { reads: () => undefined })).activity).toEqual([]);
  });
});
