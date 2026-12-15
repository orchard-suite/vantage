/** The Desk is two lists from the one fold its card reads (ORC-4026 point 6, VANR-398): the reader's move, and what they wait on with who holds it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { cardOf } from '../tracking/read.ts';
import { itemTurn } from '../tracking/item-turn.ts';
import { START_IT } from '../tracking/mine.ts';
import { SHAPED } from '../tracking/footing-kit.ts';
import { link, move, put } from '../tracking/write.ts';
import { readDesk } from './read.ts';
import { stageOf } from './stage.ts';

const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** Three approved plans at Ready: one nobody will start, one that waits on it, and one handed to agents. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Show the cached prices', 'Warm the cache'].entries()) {
    await put(t.ctx, ada.principal, { kind: 'SB', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${i}`);
    await move(t.ctx, ada.principal, `ADA-${i + 1}`, { to: 'shaping' }, `s${i}`);
    await move(t.ctx, ada.principal, `ADA-${i + 1}`, { to: 'ready' }, `r${i}`);
  }
  await link(t.ctx, ada.principal, 'ADA-2', { rel: 'waits-on', target: 'ADA-1' }, 'l2');
  await put(t.ctx, ada.principal, { item: 'ADA-3', delegate: true }, 'd3');
  return { ada: ada.principal };
});

describe("the Inbox and an item's next turn", () => {
  test("the Inbox holds an item on the reader's move exactly when the card's fold names them, and lists the rest as waits with who holds each", async () => {
    const t = await shop();
    const { ada } = t.made;
    const { desk, mine } = await readDesk(t.ctx, ada, (s) => s);
    for (const key of ['ADA-1', 'ADA-2', 'ADA-3']) {
      const f = await findItem(t.ctx, ada, key);
      const { turn } = await itemTurn(t.ctx, f.item, f.kind.definition);
      expect((await cardOf(t.ctx, ada, f)).turn).toBe(turn?.text);
      const theirs = turn?.mover.kind === 'person' && turn.mover.who === ada.userId;
      expect([key, [...mine.waiting.rows, ...mine.start.rows].some((r) => r.key === key), mine.waits.rows.some((r) => r.key === key)]).toEqual([key, theirs, !theirs]);
    }
    // Approved work nobody holds is the reader's to start: their move, though no ask, so the badge leaves it out.
    expect(desk.rows.filter((r) => r.key.startsWith('ADA-')).map((r) => [r.key, r.lane])).toEqual([['ADA-1', 'start']]);
    expect(desk.counts).toMatchObject({ all: 0, start: 1 });
    expect(desk.waits?.rows.map((r) => [r.key, r.holder.name, r.holder.line]).sort()).toEqual([
      ['ADA-2', 'the hub', 'the items it waits on: ADA-1'],
      ['ADA-3', 'your agents', 'the agents it is delegated to, to start it'],
    ]);
    // It offers its start, never a reshape.
    expect(mine.waiting.why['ADA-1']).toEqual([START_IT]);
    const stage = await stageOf(t.ctx, ada, desk.rows.find((r) => r.key === 'ADA-1')!, mine, []);
    expect('acts' in stage ? stage.acts.map((a) => a.label) : []).toEqual(['Start']);
  });
});
