import { expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { keptModels } from './models.ts';
import { claudeName } from './model-name.ts';

test('one answer is kept for an hour and asked once however many read at the same time; a failure keeps the last list, says why, and is asked again next time', async () => {
  const t = await bare();
  let clock = 0;
  let asked = 0;
  let fail = false;
  const kept = keptModels(
    t.ctx,
    async () => {
      asked++;
      if (fail) throw new Error('credential refused');
      return [{ value: `m${asked}`, name: 'M', description: '', efforts: [] }];
    },
    () => clock,
  );
  const [a, b] = await Promise.all([kept(), kept()]);
  expect(asked).toBe(1);
  expect(a).toBe(b);
  expect(a.reach.state).toBe('ready');
  clock += 59 * 60_000;
  expect((await kept()).models[0]?.value).toBe('m1');
  clock += 2 * 60_000;
  fail = true;
  const down = await kept();
  expect(down.models[0]?.value).toBe('m1');
  expect(down.reach).toEqual({ state: 'error', message: 'credential refused', checkedAt: new Date(clock).toISOString() });
  expect(asked).toBe(2);
  // A failure is not kept: the next read asks again, and a fresh read asks now.
  await kept();
  expect(asked).toBe(3);
  fail = false;
  expect((await kept(true)).reach.state).toBe('ready');
  expect(asked).toBe(4);
  await kept();
  expect(asked).toBe(4);
  await kept(true);
  expect(asked).toBe(5);
  await t.ctx.db.close();
});

test('a model is named with its version from its id, with or without a date, and an id of another make is not read as one', () => {
  expect(['claude-opus-5-6', 'claude-haiku-4-5-20251001[1m]', 'opus', 'harbor-large'].map(claudeName)).toEqual(['Opus 5.6', 'Haiku 4.5', undefined, undefined]);
});
