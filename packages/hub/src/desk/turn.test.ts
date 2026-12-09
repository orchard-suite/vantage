/** The Desk holds an item only when its next turn is the reader's, read from the code its card reads (VANR-398). */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { cardOf } from '../tracking/read.ts';
import { itemTurn } from '../tracking/item-turn.ts';
import { START_IT } from '../tracking/mine.ts';
import { SHAPED } from '../tracking/footing-kit.ts';
import { link, move, put } from '../tracking/write.ts';
import { readDesk } from './read.ts';
import { stageOf } from './stage.ts';

const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
  // Three approved plans at Ready: one nobody will start, one that waits on it, and one handed to agents.
  for (const [i, title] of ['Cache the prices', 'Show the cached prices', 'Warm the cache'].entries()) {
    await put(t.ctx, ada.principal, { kind: 'SB', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${i}`);
    await move(t.ctx, ada.principal, `ADA-${i + 1}`, { to: 'shaping' }, `s${i}`);
    await move(t.ctx, ada.principal, `ADA-${i + 1}`, { to: 'ready' }, `r${i}`);
  }
  await link(t.ctx, ada.principal, 'ADA-2', { rel: 'waits-on', target: 'ADA-1' }, 'l2');
  await put(t.ctx, ada.principal, { item: 'ADA-3', delegate: true }, 'd3');
  return { t, ada };
}

describe("the Desk and an item's next turn", () => {
  test('an item at Ready that waits on another item, or is handed to agents, is not on the Desk', async () => {
    const { t, ada } = await seeded();
    const { desk } = await readDesk(t.ctx, ada.principal, (s) => s);
    expect(desk.rows.filter((r) => r.key.startsWith('ADA-')).map((r) => r.key)).toEqual(['ADA-1']);
    expect(desk.counts.all).toBe(1);
  });

  test('approved work nobody will start shows once, as that fact, and offers its start, never a reshape', async () => {
    const { t, ada } = await seeded();
    const { desk, mine } = await readDesk(t.ctx, ada.principal, (s) => s);
    const row = desk.rows.find((r) => r.key === 'ADA-1')!;
    expect(mine.waiting.why['ADA-1']).toEqual([START_IT]);
    expect(row.where).toContain(`your turn: ${START_IT}`);
    const stage = await stageOf(t.ctx, ada.principal, row, mine, []);
    const labels = 'acts' in stage ? stage.acts.map((a) => a.label) : [];
    expect(labels).toEqual(['Start']);
  });

  test("the Desk holds an item exactly when its card's next turn is the reader's", async () => {
    const { t, ada } = await seeded();
    const { mine } = await readDesk(t.ctx, ada.principal, (s) => s);
    const turns: Record<string, string | undefined> = {};
    for (const key of ['ADA-1', 'ADA-2', 'ADA-3']) {
      const f = await findItem(t.ctx, ada.principal, key);
      const card = await cardOf(t.ctx, ada.principal, f);
      const { turn } = await itemTurn(t.ctx, f.item, f.kind.definition);
      expect(card.turn).toBe(turn?.text);
      turns[key] = card.turn;
      expect(mine.waiting.rows.some((r) => r.key === key)).toBe(turn?.person?.as === 'owner');
    }
    expect(turns['ADA-2']).toBe('the items it waits on: ADA-1');
    expect(turns['ADA-3']).toBe('the agents it is delegated to, to start it');
    expect(turns['ADA-1']).toContain('to start it or hand it to agents: nobody holds it and it is not delegated');
  });
});
