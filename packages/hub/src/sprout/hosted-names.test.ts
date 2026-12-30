/** One title for a conversation on the hub and on its person's machine (ORC-0077 point 5). */
import { afterEach, expect, test } from 'bun:test';
import { ASKS } from '@vantage/host';
import { SPROUT_API, SPROUT_HOSTS_API, type ConversationSummary, type SproutHost } from './contract.ts';
import { ANA, BEN, hostBench, MACHINE } from './hosted-bench.ts';
import { until } from './testing.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

test("a rename on the hub reaches the machine, one its person made there becomes the title here, and another person's line renames nothing", async () => {
  const h = (bench = await hostBench());
  const line = h.connect(ANA, { can: ['names'] });
  await until(async () => (await h.call(ANA, SPROUT_HOSTS_API)).body['hosts'] as SproutHost[], (x) => x[0]?.agent !== undefined);
  const c = await h.open(ANA);
  await h.say(ANA, c.id, ASKS.reply('PLUM'));
  await h.when(c.id, (e) => h.ended(e).length === 1);
  const title = async () => ((await h.call(ANA, `${SPROUT_API}/${c.id}`)).body as unknown as ConversationSummary).title;
  expect(line.down[0]).toMatchObject({ do: 'start', name: await title(), mark: '🌱' });
  const renames = () => line.down.flatMap((d) => (d.do === 'rename' ? [`${d.mark} ${d.name}`] : []));

  expect((await h.call(ANA, `${SPROUT_API}/${c.id}`, 'PATCH', { title: 'The till' })).status).toBe(200);
  await until(async () => renames(), (r) => r.length === 1);

  // The machine is told it back, so its mark leads it there again.
  const named = (as: typeof ANA, name: string) => h.call(as, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [JSON.stringify({ named: { conversation: c.id, name } })] });
  await named(ANA, 'The counter');
  expect(await title()).toBe('The counter');
  await until(async () => renames(), (r) => r.length === 2);
  expect(renames()).toEqual(['🌱 The till', '🌱 The counter']);
  await h.name(BEN);
  await named(BEN, 'The drawer');
  expect(await title()).toBe('The counter');
});
