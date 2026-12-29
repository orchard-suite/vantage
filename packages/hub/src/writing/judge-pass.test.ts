/** The judge's timed reads: each costs a model call for what it reads, so the hub runs one at a time, however many workers it has. */
import { expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { passWhenDue } from './judge-pass.ts';

test('two workers never pay for the same read, and a read that failed waits its turn like any other', async () => {
  const h = await bare();
  let runs = 0;
  const pass = (): Promise<boolean> =>
    passWhenDue(h.ctx, 'shop reads', 600_000, async () => {
      runs++;
      await h.ctx.db.query('select 1');
      if (runs === 2) throw new Error('the model is away');
    });
  expect((await Promise.all([pass(), pass(), pass()])).filter(Boolean)).toHaveLength(1);
  expect(await pass()).toBe(false);
  await h.ctx.db.query("update judge_passes set next_at = now() where pass = 'shop reads'");
  await expect(pass()).rejects.toThrow('the model is away');
  expect(await pass()).toBe(false);
  expect(runs).toBe(2);
  await h.close();
});
