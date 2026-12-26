/** A builder on its item (VAN-3131): its turn ends only when the item is done, waits, or asks; any other end is a stop the hub starts again, in the same conversation. */
import { afterEach, expect, test } from 'bun:test';
import { SPROUT_HOSTS_API, type SproutHost } from './contract.ts';
import { ANA, hostBench, ITEM } from './hosted-bench.ts';
import { RUN_RESUMED } from './about.ts';
import { until } from './testing.ts';
import { personPrincipal } from '../models/desk.ts';
import { findItem } from '../tracking/access.ts';
import { orderPass } from '../tracking/order-check.ts';
import { startItem } from '../tracking/start.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

test("a builder's turn is its hold on the item: one that ends early starts again in the same chat, told why and what is left, a second goes to its person, and one that asks or waits is let rest and put away", async () => {
  const h = (bench = await hostBench());
  const { db } = h.t.ctx;
  const line = h.connect(ANA, { can: ['hold'], laterMs: 400 });
  await until(async () => (await h.call(ANA, SPROUT_HOSTS_API)).body['hosts'] as SproutHost[], (x) => x[0]?.agent !== undefined);
  const p = (await personPrincipal(db, h.key(ANA).userId))!;
  const at = async () => (await findItem(h.t.ctx, p, ITEM.key)).item;
  const id = (await at()).id;
  await startItem(h.t.ctx, p, ITEM.key, false, 'press-1');
  const pass = () => orderPass(h.t.ctx, h.orgId);
  await pass();
  const chat = async () => db.query<{ id: string }>("select id from sprout_conversations where item_id = $1 and works = 'start'", [id]);
  const [first] = await chat();
  const hows = async (n: number) => until(() => db.query<{ how: string }>("select data ->> 'how' as how from item_events where item_id = $1 and type = 'released' order by position", [id]), (r) => r.length >= n);
  // The scripted agent answers and ends its turn with the item open: the item is let go of, and the check starts it again in its own chat.
  expect((await hows(1)).map((r) => r.how)).toEqual(['rested']);
  await pass();
  const words = (await h.when(first!.id, (e) => h.ended(e).length === 2)).flatMap((x) => (x.kind === 'queued' ? [x.text] : []));
  expect(words[1]).toStartWith(RUN_RESUMED);
  expect(words[1]).toContain('Why it stopped: It ended its turn before the work was done.');
  expect((await chat()).length).toBe(1);
  expect(line.down.filter((d) => d.do === 'send').map((d) => d.do === 'send' && d.hold)).toEqual([true, true]);
  expect(line.down.some((d) => d.do === 'settle')).toBe(false);
  // Twice with nothing gained: its person is asked, on the item, and only now the chat may be put away.
  await hows(2);
  await pass();
  expect((await at()).questions.length).toBe(1);
  await pass();
  await until(async () => line.down.map((d) => d.do), (d) => d.at(-1) === 'settle');
  expect(h.ended(await h.events(first!.id)).length).toBe(2);
});
