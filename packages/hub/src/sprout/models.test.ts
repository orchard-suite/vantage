import { expect, test } from 'bun:test';
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk';
import { testApp } from '../testing.ts';
import { keptModels, sproutModelOf } from './models.ts';

test("Claude Code's row reads as the picker shows it: levels only where the model takes them, and none Sprout does not know", () => {
  const thinks: ModelInfo = { value: 'harbor', displayName: 'Harbor', description: 'Able', supportsEffort: true, supportedEffortLevels: ['low', 'high', 'max'] };
  const plain: ModelInfo = { value: 'skiff', displayName: '', description: 'Quick', supportedEffortLevels: ['low'] };
  expect(sproutModelOf(thinks)).toEqual({ value: 'harbor', name: 'Harbor', description: 'Able', efforts: ['low', 'high', 'max'] });
  expect(sproutModelOf(plain)).toEqual({ value: 'skiff', name: 'skiff', description: 'Quick', efforts: [] });
});

test('one answer is kept for an hour and asked once however many read at the same time; a failure keeps the last list, says why, and is asked again next time', async () => {
  const t = await testApp();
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
