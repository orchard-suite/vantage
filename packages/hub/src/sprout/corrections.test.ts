/** What a person's words after an answer teach (ORC-4024, VAN-5021): the thumb and the correction kept without their words, and their old work the daily chief brings back up. */
import { ANA, BEN, hostBench, ITEM } from './hosted-bench.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { keepHistory } from '../friction/days.ts';
import type { JsonAsk } from '../writing/title-judge.ts';
import { ASKS } from '@vantage/host';
import { SPROUT_API, type Rating } from './contract.ts';
import { keepable, readCorrections } from './corrections.ts';
import { correctionsOf } from './corrections-read.ts';
import { noteNamed, remindedIn } from './old-items.ts';
import { append } from './store.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

describe('a correction', () => {
  test('is counted by its thumb and by what the person wrote next, once each, and keeps no word, name, or conversation the platform team could read', async () => {
    const h = (bench = await hostBench());
    const { db } = h.t.ctx;
    h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    const [first] = h.ended(await h.when(c.id, (e) => h.ended(e).length === 1));
    const rate = (as: Record<string, string>, turn: string, rating: Rating | null) => h.call(as, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'rate', turn, rating });
    // Only its own person rates it, and only an answer it gave.
    expect((await rate(BEN, first!.turn, 'down')).status).toBeGreaterThanOrEqual(400);
    expect((await rate(ANA, 'no-such-turn', 'down')).status).toBe(409);
    expect((await rate(ANA, first!.turn, 'up')).status).toBe(200);
    expect((await rate(ANA, first!.turn, null)).status).toBe(200);
    expect(await correctionsOf(db, h.t.made.orgId)).toMatchObject({ answers: 1, turnedBack: 0, ups: 0, downs: 0 });
    expect((await rate(ANA, first!.turn, 'down')).status).toBe(200);
    expect((await h.events(c.id)).filter((e) => e.kind === 'rated').map((e) => e.kind === 'rated' && e.rating)).toEqual(['up', null, 'down']);

    await h.say(ANA, c.id, 'No, I asked for the name of the fruit that is on sale in Harbor Lane today.');
    await h.when(c.id, (e) => h.ended(e).length === 2);
    await h.say(ANA, c.id, 'And what does it cost?');
    await h.when(c.id, (e) => h.ended(e).length === 3);
    const seen: string[] = [];
    const ask: JsonAsk = async (r) => {
      seen.push(r.prompt);
      return { verdicts: [{ n: 1, corrects: true, said: 'It gave one word where the person wanted the item on sale.', label: 'Answers that miss what was asked' }, { n: 2, corrects: false }] };
    };
    expect(await readCorrections(h.t.ctx, ask)).toBe(2);
    expect(seen[0]).toContain('thumb="down"');
    expect(await readCorrections(h.t.ctx, ask)).toBe(0);
    expect(await correctionsOf(db, h.t.made.orgId)).toMatchObject({ answers: 3, turnedBack: 1, downs: 1, kinds: [{ label: 'Answers that miss what was asked', times: 1, before: 0, downs: 1, said: ['It gave one word where the person wanted the item on sale.'] }] });

    // It reaches the person's own friction score, and the room says the kind and never who.
    await keepHistory(db, h.t.made.orgId, h.t.made.ids[0]!, new Date(Date.now() - 86_400_000));
    expect(await db.query("select measure, sum(n)::int as n from person_days where user_id = $1 and measure in ('answered', 'corrected') group by 1 order by 1", [h.t.made.ids[0]])).toEqual([{ measure: 'answered', n: 3 }, { measure: 'corrected', n: 1 }]);
    const room = (await h.call(ANA, '/api/v1/text/read?address=friction%23hub')).body['text'] as string;
    expect(room).toContain('| Answers that miss what was asked | 1 | 0 | 1 |');
    expect(room).toContain("turned back 1 of Sprout's 3 answers");
    // The count outlives the conversation.
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`, 'DELETE')).status).toBeLessThan(300);
    expect((await correctionsOf(db, h.t.made.orgId)).turnedBack).toBe(1);
  }, 20_000);

  test('whose sentence quotes the person or names anyone or anything is counted with no sentence', () => {
    const message = 'No, I asked for the price of the blue kettle, not a table of every kettle we sell.';
    const kept = (said: string) => keepable(said, message, ['Grace']);
    expect(kept('It gave a long table where one price was wanted.')).toBe('It gave a long table where one price was wanted.');
    for (const said of ['The person asked for the price of the blue kettle.', 'Grace wanted one price.', 'It left SHOP-12 out.', 'See https://shop.example.com.', 'Write to buyer@example.com.', 'x'.repeat(300), '', 7]) expect(kept(said as string)).toBeUndefined();
  });
});

test("the daily chief is handed an old open item on the same thing, once a day and in no other chat, and one its answer named counts as acted on when its person moves it", async () => {
  const h = (bench = await hostBench());
  const { db } = h.t.ctx;
  const line = h.connect(ANA);
  const words = (): string[] => line.down.flatMap((d) => (d.do === 'send' ? [d.words] : []));
  const chief = (await h.open(ANA)).id;
  await db.query('update sprout_conversation_rows set day = current_date where id = $1', [chief]);
  await h.say(ANA, chief, 'Should we cache the prices?');
  await h.when(chief, (e) => h.ended(e).length === 1);
  // It moved today, so it is no news.
  expect(words().at(-1)).not.toContain(ITEM.title);
  await db.query("update item_rows set state_since = now() - interval '20 days' where key = $1", [ITEM.key]);
  const other = (await h.open(ANA)).id;
  await h.say(ANA, other, 'Should we cache the prices?');
  await h.when(other, (e) => h.ended(e).length === 1);
  expect(words().at(-1)).not.toContain(ITEM.title);
  await h.say(ANA, chief, 'Should we cache the prices?');
  await h.when(chief, (e) => h.ended(e).length === 2);
  expect(words().at(-1)).toContain(`- ${ITEM.key} "${ITEM.title}"`);
  // Once a day.
  await h.say(ANA, chief, 'And cache the prices of the till too?');
  await h.when(chief, (e) => h.ended(e).length === 3);
  expect(words().at(-1)).not.toContain(ITEM.title);
  // An answer that named it is noted, and a move of its person's after that is acting on it.
  const [told] = await db.query<{ message: string; turn: string }>('select r.message, q.turn from chief_reminders r join sprout_queue q on q.id = r.message');
  const month = new Date().toISOString().slice(0, 7);
  const counts = () => remindedIn(db, h.t.made.orgId, month, 'UTC');
  await noteNamed(h.t.ctx, { conversationId: chief, turn: told!.turn, message: told!.message });
  expect(await counts()).toEqual({ mentioned: 0, acted: 0 });
  await append(db, chief, [{ kind: 'text', turn: told!.turn, block: 9, delta: `${ITEM.key} still waits on this.` }]);
  await noteNamed(h.t.ctx, { conversationId: chief, turn: told!.turn, message: told!.message });
  expect(await counts()).toEqual({ mentioned: 1, acted: 0 });
  expect(await h.call({ ...ANA, 'idempotency-key': 'move-1' }, `/api/v1/items/${ITEM.key}/move`, 'POST', { to: 'doing' })).toMatchObject({ status: 200 });
  expect(await counts()).toEqual({ mentioned: 1, acted: 1 });
}, 20_000);
