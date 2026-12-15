import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { bare, type TestApp } from '../testing.ts';
import { channelName } from '../db/db.ts';
import { put } from './write.ts';
import { tellFeed } from './feed-teller.ts';
import { PERSON_CHANNEL_PREFIX } from './store.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** Listens on a channel; `until(x)` resolves once x is heard, so a test waits on a notice, never on the clock. */
async function ear(t: TestApp, channel: string) {
  const heard: string[] = [];
  const waiting = new Map<string, () => void>();
  const stop = await t.ctx.db.listen(channel, (x) => {
    heard.push(x);
    waiting.get(x)?.();
  });
  const until = (x: string): Promise<void> => (heard.includes(x) ? Promise.resolve() : new Promise((r) => waiting.set(x, r)));
  /** Sends a last notice and waits for it: every notice sent before it has come by then. */
  const drain = async (): Promise<void> => {
    await t.ctx.db.notify(channel, 'end');
    await until('end');
  };
  return { heard, until, drain, stop };
}

describe('nothing is told from inside a write (VAN-3120)', () => {
  test('a notice made in a transaction waits for its commit, goes once, and a rollback drops it', async () => {
    const t = await bare();
    const { heard, drain, stop } = await ear(t, 'vantage_test_held');
    await t.ctx.db.transaction(async (tx) => {
      await tx.notify('vantage_test_held', 'one');
      await tx.notify('vantage_test_held', 'one');
      await tx.notify('vantage_test_held', 'two');
      expect(heard).toEqual([]);
    });
    await t.ctx.db
      .transaction(async (tx) => {
        await tx.notify('vantage_test_held', 'never');
        throw new Error('roll back');
      })
      .catch(() => undefined);
    await drain();
    expect(heard).toEqual(['one', 'two', 'end']);
    await stop();
  });

  test('the teller tells each person once for a stretch of the feed, and a second teller of the same stretch tells nothing', async () => {
    const t = await bare();
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const { heard, drain, stop } = await ear(t, channelName(PERSON_CHANNEL_PREFIX, me.principal.userId));
    expect(await tellFeed(t.ctx.db)).toBe(0);
    for (let i = 0; i < 5; i++) await put(t.ctx, me.principal, { kind: 'SW', title: `Item ${i}`, owner: 'me' }, `p${i}`);
    const [a, b] = await Promise.all([tellFeed(t.ctx.db), tellFeed(t.ctx.db)]);
    expect(Math.min(a, b)).toBe(0);
    expect(Math.max(a, b)).toBeGreaterThan(0);
    expect(await tellFeed(t.ctx.db)).toBe(0);
    // The writes told nothing themselves; the one teller told once.
    await drain();
    expect(heard).toEqual(['{"items":true}', 'end']);
    await stop();
  });

  test('only the database drivers send a notice to Postgres themselves', () => {
    const root = join(import.meta.dir, '..');
    const drivers = new Set(['db/postgres.ts', 'db/pglite.ts', 'db/db.ts']);
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith('.ts') && !n.endsWith('.test.ts') ? [join(dir, n)] : []));
    const raw = walk(root).filter((f) => !drivers.has(relative(root, f)) && /pg_notify|\bnotify\s+vantage/i.test(readFileSync(f, 'utf8')));
    expect(raw.map((f) => relative(root, f))).toEqual([]);
  });
});
