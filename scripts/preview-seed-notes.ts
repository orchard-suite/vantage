/**
 * The preview hub's notes (VAN-5017): an item two agent turns and a week of
 * talk went over, a record people argued about, and a diagram with notes on
 * its boxes, so each shows what is open, what was settled and how, and what
 * only informs.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
interface Person {
  readonly headers: Headers;
  readonly email: string;
  readonly id: string;
}

export async function seedNotes(t: TestApp, call: Call, { ada, bob, sam }: { readonly ada: Person; readonly bob: Person; readonly sam: Person }, agent: (run: string) => Headers, space: string): Promise<string> {
  const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title: 'Every store shows the same price as the web', owner: ada.email, body: 'A price that changes on the web takes up to a day to reach the stores. Shoppers see two prices for one thing.\n\n## Done when\n- A new price is on every shelf in five minutes.\n- A store that is offline gets the price when it is back.', labels: { size: 'M' } })) as { key: string };
  const at = `/items/${key}`;
  /** Writes, and answers the number the note took. */
  const say = async (h: Headers, text: string, more: Record<string, unknown> = {}): Promise<number> => {
    await call(h, 'POST', `${at}/notes`, { text, ...more });
    return (await t.ctx.db.query<{ id: number }>("select max(e.position)::int as id from item_events e join item_rows i on i.id = e.item_id where i.key = $1 and e.type = 'noted'", [key]))[0]!.id;
  };
  // By now the preview's house and this space spent past their caps, which stops every agent; both are lifted while these two work.
  await call(ada.headers, 'PUT', '/admin/limits', { house: { amount: null, currency: 'USD' }, spaces: [{ space: '*', day: 100_000, month: 100_000 }] });
  const first = agent('run-price-1');
  const second = agent('run-price-2');
  await say(bob.headers, 'The Orders API reads prices from its own copy. That copy is what goes stale.');
  await say(sam.headers, 'Two stores still run the old label printer. Their labels take a minute longer.');
  await say(bob.headers, 'The price feed has no order. Two changes close together can land the wrong way round.');
  await call(first, 'POST', `${at}/hold`, { claim: 60 });
  await say(first, 'I read how a price moves today. The web writes to Postgres, a job copies it to the Orders API each night, and the stores read from there.\n\nThe copy is the slow part. I will send each change on NATS and let the stores listen.');
  const cache = await say(first, 'Should the price cache keep the last price when a store is offline?');
  await call(first, 'POST', `${at}/release`, { run: { summary: 'Prices go out on NATS.', proof: ['commit 7d1e0ab'], seconds: 2100, cost: { amount: 2.1, currency: 'USD' } } });
  await say(ada.headers, 'Yes. A shelf with no price is worse than an old one.', { replyTo: cache });
  await call(ada.headers, 'POST', `${at}/notes/${cache}/settle`, { outcome: 'A store that is offline shows the last price it had.' });
  const load = await say(bob.headers, 'Can the test store take a full day of price changes at once?');
  await say(sam.headers, 'It took them in four minutes.', { replyTo: load });
  await call(bob.headers, 'POST', `${at}/notes/${load}/settle`, { outcome: 'Yes. The test store took a full day of changes in four minutes.' });
  await call(ada.headers, 'PUT', '/items', { item: key, labels: { size: 'L' } });
  await call(second, 'POST', `${at}/hold`, { claim: 120 });
  await say(second, 'Every store in the test set shows a new price in under two minutes. The two with the old printer take three.');
  await say(sam.headers, 'The banner that says prices may differ can go once this ships.');
  await say(second, 'The label printer drops a price that has no currency. I added one to each message.\n\n- The feed names the currency.\n- The printer reads it.\n- A message with none is refused.');
  await say(bob.headers, `Which store goes first? <@${ada.id}> knows who can stay late.`);
  const sale = await say(sam.headers, `Can this ship before the spring sale? <@${bob.id}>, your team runs the labels.`);
  await say(ada.headers, 'I would like that too.', { replyTo: sale });
  await call(ada.headers, 'PUT', '/admin/limits', { house: { amount: 300, currency: 'USD' }, spaces: [{ space: '*', day: 50, month: 500 }] });
  const [{ id }] = (await t.ctx.db.query<{ id: string }>('select id from item_rows where key = $1', [key])) as [{ id: string }];
  // Days went by over it: people wrote hours apart, and an agent minutes apart, in the order it was said.
  await t.ctx.db.query(
    `with ev as (select e.id, e.position, case when e.type = 'claimed' or (e.agent_id is null and e.type in ('noted', 'note-settled', 'changed')) then 190 else 11 end as gap from item_events e where e.item_id = $1),
          back as (select id, coalesce(sum(gap) over (order by position desc rows between unbounded preceding and 1 preceding), 0)::int + 6 as mins from ev)
     update item_events e set at = now() - make_interval(mins => back.mins) from back where e.item_id = $1 and e.id = back.id`,
    [id],
  );
  await record(call, { ada, bob });
  await diagram(t, call, { ada, bob, sam }, space);
  return key;
}

async function record(call: Call, { ada, bob }: { readonly ada: Person; readonly bob: Person }): Promise<void> {
  const { decision } = (await call(ada.headers, 'POST', '/registries/BEA/decisions', {
    category: 3,
    decidedOn: '2026-12-01',
    deciders: [ada.email],
    title: 'Every store reads its prices from one feed',
    context: 'Each store asked the Orders API for its prices, and each kept a copy of its own.',
    decision: 'Every store reads its prices from one feed.',
    consequences: '### Benefits\n\nA shopper sees one price.\n\n### Costs\n\nA store that is offline shows an old price.',
    alternatives: [{ option: 'Each store asks for prices once an hour', rejected: 'An hour is too long.' }],
  })) as { decision: { ref: string } };
  const notes = `/decisions/${decision.ref}/comments`;
  const at = async (h: Headers, text: string, replyTo?: string): Promise<string> => ((await call(h, 'POST', notes, { text, ...(replyTo ? { replyTo } : {}) })) as { id: string }).id;
  const how = await at(bob.headers, 'How long does a store keep the last price it had?');
  await at(ada.headers, 'Until it is back. We can look at a limit once two stores have run it.', how);
  const who = await at(bob.headers, 'Does the web store read the same feed?');
  await call(ada.headers, 'POST', `${notes}/${who}/resolve`, { resolved: true, outcome: 'Yes. The web store reads the same feed.' });
}

async function diagram(t: TestApp, call: Call, { ada, bob, sam }: { readonly ada: Person; readonly bob: Person; readonly sam: Person }, space: string): Promise<void> {
  const yaml = `title: How a price reaches a shelf
nodes:
  - { name: Web store, type: web }
  - { name: Orders API, type: api }
  - { name: Price cache, type: database }
  - { name: Label printer, type: service }
relations:
  - { from: web-store, to: orders-api, label: sends the new price, tags: [price] }
  - { from: orders-api, to: price-cache, label: keeps the last one, tags: [price] }
  - { from: orders-api, to: label-printer, label: prints the label, tags: [price] }
views:
  - { id: price, title: How a price reaches a shelf, question: Which way does a new price go?, include: { tags: [price] } }
`;
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'How a price reaches a shelf', yaml });
  const [doc] = await t.ctx.db.query<{ id: string }>("select id from documents where name = 'How a price reaches a shelf'");
  const notes = `/documents/${doc!.id}/comments`;
  const at = async (h: Headers, text: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(h, 'POST', notes, { text, view: 'price', ...more })) as { id: string }).id;
  const mail = await at(sam.headers, 'Is the nightly copy still here?', { targets: ['orders-api'] });
  await call(ada.headers, 'POST', `${notes}/${mail}/resolve`, { resolved: true, outcome: 'No, it left when the feed came.' });
  const front = await at(ada.headers, 'The cache should sit in front of both stores. Today only the web store reads it.', { targets: ['price-cache', 'web-store'] });
  await at(bob.headers, 'Agreed. I will move it.', { replyTo: front });
  await at(bob.headers, 'Does this still call the old label service?', { targets: ['label-printer'] });
  for (const [h, box, kind] of [[bob.headers, 'orders-api', 'up'], [sam.headers, 'orders-api', 'up'], [sam.headers, 'price-cache', 'question']] as const) await call(h, 'POST', `/documents/${doc!.id}/reactions`, { view: 'price', box, kind });
}
