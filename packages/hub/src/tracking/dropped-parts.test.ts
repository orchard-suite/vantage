/** Work whose every part was dropped shipped nothing: the hub never calls it done, and asks its owner whether to drop it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from './access.ts';
import { PARTS_DROPPED_HEAD } from './hub-questions.ts';
import { answerQuestion } from './questions.ts';
import { tick } from './tick.ts';
import { move, put } from './write.ts';

const KINDS = { DEL: 'delivery-expedited', ROAD: 'roadmap-item', SW: 'work-item' };
const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const [prefix, on] of Object.entries(KINDS)) {
    const yaml = `title: ${prefix} plan\nkind: { prefix: ${prefix}, name: ${prefix} plan, base: ${on}, parts: [${prefix}] }\nviews: []\n`;
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  }
  return { p: me.principal };
});

async function split(kind: keyof typeof KINDS) {
  const t = await base();
  const { p } = t.made;
  const make = async (title: string, parent?: string): Promise<string> => (await put(t.ctx, p, { kind, title, owner: 'me', ...(parent ? { parent } : { body: '## Done when\n\n- A price shows in a second.\n' }) }, title)).key;
  const top = await make('Prices load fast');
  const parts = [await make('Cache the prices', top), await make('Read through the cache', top)] as const;
  let n = 0;
  const go = (key: string, to: string) => move(t.ctx, p, key, { to, note: 'The sale was called off.' }, `m${n++}`);
  const item = async (key = top) => (await findItem(t.ctx, p, key)).item;
  return { t, p, top, parts, go, item };
}

describe('work whose every part was dropped', () => {
  test('past its check it goes back to open work, never Shipped, and its owner can drop it', async () => {
    const { t, p, top, parts, go, item } = await split('DEL');
    await tick(t.ctx, p, top, { criterion: 1, check: 'looked at the page' }, 't1');
    expect((await item()).state).toBe('delivery');
    for (const part of parts) await go(part, 'dropped');
    const s = await item();
    expect(s.class).toBe('not-started');
    expect(s.questions.map((q) => [q.header, q.choices?.[0]?.label])).toEqual([[PARTS_DROPPED_HEAD, 'Drop it']]);
    expect(s.questions[0]!.to).toEqual([s.owner!]);
    const classes = await t.ctx.db.query<{ class: string }>("select data ->> 'class' as class from item_events where item_id = $1 and type = 'moved'", [s.id]);
    expect(classes.map((r) => r.class)).not.toContain('done');
    await go(top, 'dropped');
    expect((await item()).state).toBe('dropped');
  });

  test('its last line ticked after the parts were dropped does not finish it', async () => {
    const { t, p, top, parts, go, item } = await split('SW');
    for (const part of parts) await go(part, 'dropped');
    await tick(t.ctx, p, top, { criterion: 1, check: 'looked at the page' }, 't1');
    expect((await item()).class).not.toBe('done');
  });

  test('it asks once, takes the question back when a part is open again, and never repeats one that was answered', async () => {
    const { t, p, top, parts, go, item } = await split('ROAD');
    await go(parts[0], 'dropped');
    expect((await item()).questions).toEqual([]);
    await go(parts[1], 'dropped');
    expect((await item()).questions).toHaveLength(1);
    await go(parts[1], 'planned');
    expect((await item()).questions).toEqual([]);
    await go(parts[1], 'dropped');
    await answerQuestion(t.ctx, p, top, { option: 'Keep it open' }, 'a1');
    await tick(t.ctx, p, top, { criterion: 1, check: 'looked at the page' }, 't1');
    const s = await item();
    expect([s.state, s.questions]).toEqual(['planned', []]);
  });

  test('one part that shipped still ships it, with the other dropped', async () => {
    const { parts, go, item } = await split('ROAD');
    await go(parts[0], 'dropped');
    await go(parts[1], 'reported');
    const s = await item();
    expect([s.class, s.questions]).toEqual(['done', []]);
  });
});
