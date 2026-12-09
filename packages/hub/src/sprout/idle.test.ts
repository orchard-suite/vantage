import { describe, expect, test } from 'bun:test';
import { ended, rig } from './run-rig.ts';
import { enqueue } from './store.ts';
import { done, TEST_SESSION, until } from './testing.ts';

describe('a session at rest (VAN-5042 point 9)', () => {
  test('its process ends a set while after its turn; the next message resumes it from the database and counts as resumed with its cache reads', async () => {
    const r = await rig([async ({ say }) => say(done(0.01, 100, 20))], { idleMs: 20 });
    await enqueue(r.ctx.db, r.row.id, 'one', undefined);
    await r.run.pump();
    await r.until(ended(1));
    // Nobody writes: the process ends and the conversation is let go.
    await until(async () => r.closed, (closed) => closed.includes(r.row.id));
    expect(r.claude.closes).toBe(1);

    const next = await r.takenBy('a', [async ({ say }) => say(done(0.002, 5, 20, 100))]);
    await enqueue(r.ctx.db, r.row.id, 'two', undefined);
    await next.run.pump();
    const es = await r.until(ended(2));
    expect(next.claude.starts[0]).toMatchObject({ resume: TEST_SESSION });
    // The same opening as before: the instructions are made from these alone, so the resumed turn reads the cache.
    const opening = (o: (typeof r.claude.starts)[number]) => ({ person: o.person, outside: o.door.outside, tools: Object.keys(o.door.servers), mode: o.mode, model: o.model });
    expect(opening(next.claude.starts[0]!)).toEqual(opening(r.claude.starts[0]!));
    expect(next.claude.received[0]).toContain('two');
    expect(es.filter((e) => e.kind === 'turn.ended').map((e) => (e.kind === 'turn.ended' ? e.outcome : ''))).toEqual(['done', 'done']);
    const turns = await r.ctx.db.query<{ resumed: boolean; cache_read_tokens: number }>('select resumed, cache_read_tokens from sprout_turns where conversation_id = $1 order by created_at', [r.row.id]);
    expect(turns).toEqual([
      { resumed: false, cache_read_tokens: 0 },
      { resumed: true, cache_read_tokens: 100 },
    ]);
    await next.run.close();
    await r.ctx.db.close();
  });
});
