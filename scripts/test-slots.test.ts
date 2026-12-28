import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nextUp, Slots } from './test-slots.ts';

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

  test('a line of one goes in the order its runs came, tells each how many are ahead, and gives a run that comes back its place', async () => {
    const dir = pool();
    const order: string[] = [];
    const told: number[] = [];
    const first = new Slots(dir, 1, fast);
    const slot = await first.take();
    const began = Date.now();
    const wait = async (name: string, onPlace: (ahead: number) => void = () => {}, since?: number): Promise<void> => {
      const line = new Slots(dir, 1, { ...fast, onPlace, ...(since === undefined ? {} : { since }) });
      await line.run(async () => void order.push(name));
      line.close();
    };
    const second = wait('second');
    await Bun.sleep(10);
    const third = wait('third', (n) => told.push(n));
    await Bun.sleep(20);
    const back = wait('back', () => {}, began - 1000);
    await Bun.sleep(20);
    first.give(slot);
    await Promise.all([second, third, back]);
    first.close();
    expect(order).toEqual(['back', 'second', 'third']);
    expect(told[0]).toBe(2);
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

  test('a run that holds nothing goes before a run that holds slots, however long that one has waited', () => {
    const waiting = [
      { ticket: 'wait-1-10-a', run: '10', since: 1 },
      { ticket: 'wait-9-20-b', run: '20', since: 9 },
      { ticket: 'wait-5-30-c', run: '30', since: 5 },
    ];
    expect(nextUp(waiting, new Map([['10', 3]]))?.run).toBe('30');
    expect(nextUp(waiting, new Map([['10', 3], ['30', 1]]))?.run).toBe('20');
    expect(nextUp(waiting, new Map([['10', 1], ['20', 1], ['30', 1]]))?.run).toBe('10');
  });

  test('a ticket left by a run that is gone, or one nobody touched, never holds the others back', async () => {
    const dir = pool();
    const gone = Bun.spawn(['true']);
    await gone.exited;
    writeFileSync(join(dir, `wait-1-${gone.pid}-a`), '');
    writeFileSync(join(dir, `wait-1-${process.ppid}-b`), '');
    const old = new Date(Date.now() - 120_000);
    utimesSync(join(dir, `wait-1-${process.ppid}-b`), old, old);
    const slots = new Slots(dir, 1, fast);
    expect(await slots.take()).toBe(0);
    slots.close();
    expect(readdirSync(dir)).toEqual([]);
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
