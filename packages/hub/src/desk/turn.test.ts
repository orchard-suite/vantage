/** The Desk is two lists from the one fold its card reads (ORC-4026 point 6, VANR-398): the reader's move, and what they wait on with who holds it. */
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

describe("the Inbox and an item's next turn", () => {
  test('an item at Ready that waits on another item, or is handed to agents, is what the reader waits on, each with who holds it', async () => {
    const { t, ada } = await seeded();
    const { desk } = await readDesk(t.ctx, ada.principal, (s) => s);
    // Approved work nobody holds is the reader's to start: their move, though no ask, so the badge leaves it out.
    expect(desk.rows.filter((r) => r.key.startsWith('ADA-')).map((r) => [r.key, r.lane])).toEqual([['ADA-1', 'start']]);
    expect(desk.counts).toMatchObject({ all: 0, start: 1 });
    const waits = desk.waits?.rows.map((r) => [r.key, r.holder.kind, r.holder.name, r.holder.line]).sort();
    expect(waits).toEqual([
      ['ADA-2', 'queue', 'the hub', 'the items it waits on: ADA-1'],
      ['ADA-3', 'queue', 'your agents', 'the agents it is delegated to, to start it'],
    ]);
    expect(desk.waits?.total).toBe(2);
    expect(desk.waits?.rows.every((r) => !Number.isNaN(Date.parse(r.holder.since)))).toBe(true);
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

  test("the Inbox holds an item on the reader's move exactly when the fold names them, and on what they wait on otherwise", async () => {
    const { t, ada } = await seeded();
    const { mine } = await readDesk(t.ctx, ada.principal, (s) => s);
    const turns: Record<string, string | undefined> = {};
    for (const key of ['ADA-1', 'ADA-2', 'ADA-3']) {
      const f = await findItem(t.ctx, ada.principal, key);
      const card = await cardOf(t.ctx, ada.principal, f);
      const { turn } = await itemTurn(t.ctx, f.item, f.kind.definition);
      expect(card.turn).toBe(turn?.text);
      turns[key] = card.turn;
      const theirs = turn?.mover.kind === 'person' && turn.mover.who === ada.principal.userId;
      expect([...mine.waiting.rows, ...mine.start.rows].some((r) => r.key === key)).toBe(theirs);
      expect(mine.waits.rows.some((r) => r.key === key)).toBe(!theirs);
    }
    expect(turns['ADA-2']).toBe('the items it waits on: ADA-1');
    expect(turns['ADA-3']).toBe('the agents it is delegated to, to start it');
    expect(turns['ADA-1']).toContain('to start it or hand it to agents: nobody holds it and it is not delegated');
  });
});
