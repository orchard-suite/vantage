import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { testApp } from '../testing.ts';
import { channelName } from '../db/db.ts';
import { put } from './write.ts';
import { tellFeed } from './feed-teller.ts';
import { PERSON_CHANNEL_PREFIX } from './store.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 50));

describe('nothing is told from inside a write (VAN-3120)', () => {
  test('a notice made in a transaction waits for its commit, goes once, and a rollback drops it', async () => {
    const t = await testApp();
    const heard: string[] = [];
    const stop = await t.ctx.db.listen('vantage_test_held', (x) => heard.push(x));
    await t.ctx.db.transaction(async (tx) => {
      await tx.notify('vantage_test_held', 'one');
      await tx.notify('vantage_test_held', 'one');
      await tx.notify('vantage_test_held', 'two');
      await settle();
      expect(heard).toEqual([]);
    });
    await settle();
    expect(heard).toEqual(['one', 'two']);
    await t.ctx.db
      .transaction(async (tx) => {
        await tx.notify('vantage_test_held', 'never');
        throw new Error('roll back');
      })
      .catch(() => undefined);
    await settle();
    expect(heard).toEqual(['one', 'two']);
    await stop();
    await t.ctx.db.close();
  });

  test('the teller tells each person once for a stretch of the feed, and a second teller of the same stretch tells nothing', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const heard: string[] = [];
    const stop = await t.ctx.db.listen(channelName(PERSON_CHANNEL_PREFIX, me.principal.userId), (x) => heard.push(x));
    expect(await tellFeed(t.ctx.db)).toBe(0);
    for (let i = 0; i < 5; i++) await put(t.ctx, me.principal, { kind: 'SW', title: `Item ${i}`, owner: 'me' }, `p${i}`);
    await settle();
    expect(heard).toEqual([]);
    const [a, b] = await Promise.all([tellFeed(t.ctx.db), tellFeed(t.ctx.db)]);
    expect(Math.min(a, b)).toBe(0);
    expect(Math.max(a, b)).toBeGreaterThan(0);
    await settle();
    expect(heard).toEqual(['{"items":true}']);
    expect(await tellFeed(t.ctx.db)).toBe(0);
    await stop();
    await t.ctx.db.close();
  });

  test('only the database drivers send a notice to Postgres themselves', () => {
    const root = join(import.meta.dir, '..');
    const drivers = new Set(['db/postgres.ts', 'db/pglite.ts', 'db/db.ts']);
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith('.ts') && !n.endsWith('.test.ts') ? [join(dir, n)] : []));
    const raw = walk(root).filter((f) => !drivers.has(relative(root, f)) && /pg_notify|\bnotify\s+vantage/i.test(readFileSync(f, 'utf8')));
    expect(raw.map((f) => relative(root, f))).toEqual([]);
  });
});
