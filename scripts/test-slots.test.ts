import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Slots } from './test-slots.ts';

const pool = () => mkdtempSync(join(tmpdir(), 'test-slots-'));
const fast = { pollMs: 5 };

describe('test processes shared across runs', () => {
  test('two runs at once never hold more processes than the pool has slots', async () => {
    const dir = pool();
    const runs = [new Slots(dir, 2, fast), new Slots(dir, 2, fast)];
    let now = 0;
    let most = 0;
    const work = async () => {
      most = Math.max(most, ++now);
      await Bun.sleep(15);
      now--;
    };
    await Promise.all(runs.flatMap((r) => Array.from({ length: 4 }, () => r.run(work))));
    for (const r of runs) r.close();
    expect(most).toBe(2);
  });

  test('a run waits for a slot another run holds, and takes it once it is given back', async () => {
    const dir = pool();
    const first = new Slots(dir, 1, fast);
    let waited = false;
    const second = new Slots(dir, 1, { ...fast, onWait: () => (waited = true) });
    const held = await first.take();
    const taking = second.take();
    await Bun.sleep(20);
    expect(waited).toBe(true);
    first.give(held);
    expect(await taking).toBe(0);
    second.close();
    first.close();
  });

  test('a slot left by a run that is gone is taken back', async () => {
    const dir = pool();
    const gone = Bun.spawn(['true']);
    await gone.exited;
    writeFileSync(join(dir, 'slot-0'), String(gone.pid));
    const slots = new Slots(dir, 1, fast);
    expect(await slots.take()).toBe(0);
    slots.close();
  });

  test('a slot nobody touched for too long is taken back, even when its process id is in use', async () => {
    const dir = pool();
    writeFileSync(join(dir, 'slot-0'), String(process.ppid));
    const old = new Date(Date.now() - 120_000);
    utimesSync(join(dir, 'slot-0'), old, old);
    const slots = new Slots(dir, 1, fast);
    expect(await slots.take()).toBe(0);
    slots.close();
  });

  test('closing gives back every slot and leaves nothing behind', async () => {
    const dir = pool();
    const slots = new Slots(dir, 3, fast);
    await Promise.all([slots.take(), slots.take(), slots.take()]);
    expect(existsSync(join(dir, 'slot-2'))).toBe(true);
    slots.close();
    expect(readdirSync(dir)).toEqual([]);
  });
});
