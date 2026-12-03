/** Work a person reads is short and plain, and the hub holds its length (VAN-0006). */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { put } from './write.ts';
import { claim, finish } from './work.ts';
import { WRITTEN_TITLE_MAX, RUN_TEXT_MAX } from './state.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { t, me };
}

describe('plain work text', () => {
  test('a written title past 80 characters is refused with the topic that says how; a copied one keeps the stored limit', async () => {
    const { t, me } = await seeded();
    const long = 'A nightly pass keeps the index equal to Vantage, and lag and parity are watched always';
    expect(long.length).toBeGreaterThan(WRITTEN_TITLE_MAX);
    const e = await refusal(put(t.ctx, me.principal, { kind: 'SW', title: long }, 'w1'));
    expect(e.status).toBe(400);
    expect(e.message).toContain('guide#writing-for-a-person');
    expect((await put(t.ctx, me.principal, { kind: 'SW', title: long, copied: true }, 'w2')).line).toContain('SW-1');
    expect((await put(t.ctx, me.principal, { kind: 'SW', title: 'Search finds what you may open' }, 'w3')).line).toContain('SW-2');
  });

  test('a run summary or handoff past 400 characters is refused', async () => {
    const { t, me } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    await claim(t.ctx, me.principal, 'SW-1', undefined, 'c1');
    const wall = 'word '.repeat(RUN_TEXT_MAX / 5 + 1);
    expect((await refusal(finish(t.ctx, me.principal, 'SW-1', { run: { summary: wall, proof: [] } }, 'f1'))).message).toContain(`at most ${RUN_TEXT_MAX}`);
    expect((await refusal(finish(t.ctx, me.principal, 'SW-1', { run: { summary: 'Cached the prices.', handoff: wall, proof: [] } }, 'f2'))).message).toContain(`at most ${RUN_TEXT_MAX}`);
    expect((await finish(t.ctx, me.principal, 'SW-1', { run: { summary: 'Cached the prices. Pages load faster.', proof: [] } }, 'f3')).line).toContain('SW-1');
  });
});
