/**
 * What the guide's pictures show that no other seed holds (preview-hub.ts
 * calls it late, so no key before it moves): one item written as the guide
 * says to write one, with two of its lines met and an agent on it, and
 * three asks from outside that wait in the space's request queue, the
 * first of them weighed, a style, and a story to talk over. A finished item
 * carries a note and a script, to open and copy. A request Bob sent to a
 * space he does not open shows what its asker reads; as a stakeholder of
 * it, he opens it on its queue and its roadmap. Stores keeps an Everyone
 * area, which people outside it read.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { agent as mcpAgent } from '../packages/hub/src/mcp/testing.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Headers; readonly email: string };

const BODY = `When a customer moves house, the label still shows the old address. The parcel goes to the wrong door, and the shop pays to send it again.

## Done when
- A shopper sees the new address on the label.
- A reprint shows the same address.
- A parcel that is already packed keeps the label it has.`;

const ASKS: readonly (readonly [title: string, body: string])[] = [
  ['I need two labels for a large parcel', 'A sofa goes out in two boxes. Today I print one label and copy it by hand. I would like to say how many boxes there are.'],
  ['The label printer in store four stops at noon', 'It prints all morning, and then it needs a restart after lunch.'],
  ['Can a driver see the gate code?', 'Our customers type it in the notes, and the driver never sees them.'],
];

/** What a finished item carries: a note and a script. */
const FILES: readonly (readonly [name: string, type: string, text: string])[] = [
  ['new-store.md', 'text/markdown', '# Add a store to the price list\n\n1. Open the price list, and press **Add a store**.\n2. Run `load-prices.sh` with the number of the store.\n3. Print one tag, and check its price.\n\n| Store | Prices load at |\n|---|---|\n| 12 | 5:00 AM |\n| 14 | 5:15 AM |\n'],
  ['load-prices.sh', 'text/x-shellscript', '#!/bin/sh\n# Loads the price list into one store.\nset -eu\nstore="$1"\nprices export --store "$store" > prices.csv\nprices load --store "$store" prices.csv\necho "Store $store has its prices."\n'],
];

/** One store's price board as its mockup planned it, and as it shipped. */
interface Board {
  readonly bar: string;
  readonly rows: readonly string[];
}
const PLANNED: Board = { bar: '#5b6b8c', rows: ['Oak table', 'Linen lamp', 'Wool rug'] };
const SHIPPED: Board = { bar: '#1f6f54', rows: ['Oak table', 'Linen lamp', 'Wool rug', 'Ash shelf'] };
const priceAt = (i: number): string => `$${120 + i * 45}`;
const boardPage = (b: Board): string => `<!doctype html><meta charset="utf-8"><title>Price board</title>
<style>body{margin:0;font:28px/1.4 system-ui;color:#14213d;background:#fff}header{padding:36px 48px;background:${b.bar};color:#fff;font-size:44px}p{display:flex;justify-content:space-between;margin:0;padding:28px 48px;border-bottom:1px solid #d5ded9}b{font-size:36px}</style>
<header>Store 12, prices today</header>
${b.rows.map((r, i) => `<p>${r}<b>${priceAt(i)}</b></p>`).join('\n')}`;
const boardPicture = (b: Board): string => {
  const row = (r: string, i: number): string => `<text x="48" y="${216 + i * 104}" font-size="30">${r}</text><text x="1232" y="${216 + i * 104}" font-size="36" font-weight="700" text-anchor="end">${priceAt(i)}</text><path d="M48 ${254 + i * 104}H1232" stroke="#d5ded9"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800" font-family="system-ui, sans-serif" fill="#14213d"><rect width="1280" height="800" fill="#fff"/><rect width="1280" height="130" fill="${b.bar}"/><text x="48" y="82" font-size="44" fill="#fff">Store 12, prices today</text>${b.rows.map(row).join('')}</svg>`;
};

/** The mockup the finished item was agreed from, and its screen once it shipped, each with what it shows. */
const DRAWN: readonly (readonly [name: string, type: string, text: string, says: Readonly<Record<string, string>>])[] = [
  ['price-board.html', 'text/html', boardPage(PLANNED), { caption: 'The board we agreed on' }],
  ['board-live.svg', 'image/svg+xml', boardPicture(SHIPPED), { screen: 'Price board', when: 'after', data: 'Demo shop' }],
];

/** The look of a shop's decks: a published style, with its colors, its frame, and its parts. */
const STYLE = `title: Shop style
style:
  open: [frame]
  colors:
    canvas: "#ffffff"
    ink: "#14213d"
    muted: "#4a5568"
    accent: "#1f6f54"
    rule: "#d5ded9"
    fill: "#f1f6f3"
  dark: { canvas: "#10201a", ink: "#f2f6f4", muted: "#b0c2ba", accent: "#6fd0a8", rule: "#2c463b", fill: "#1a3029" }
  frame:
    footer: "The shop: {deck}"
    number: true
  components:
    rule: { color: accent, width: 120, weight: 6 }
    card: { fill: fill, line: rule, radius: 16 }
    cover: { canvas: "#14402f", ink: "#ffffff", muted: "#cfe3da" }
  rules:
    - Every deck ends with a slide that names who to ask.
`;

/** One order, told a step at a time, so a person may record their voice over it. */
const TOUR = `title: Follow a label
nodes:
  - { id: shopper, name: Shopper, type: users, subtitle: Changes an address }
  - { id: account, name: Account page, type: api, subtitle: Keeps the address }
  - { id: labels, name: Label service, type: api, subtitle: Draws each label }
  - { id: printer, name: Store printer, type: api, subtitle: Prints it }
relations:
  - { from: shopper, to: account, label: moves house, tags: [label] }
  - { from: account, to: labels, label: sends the address, tags: [label] }
  - { from: labels, to: printer, label: prints, tags: [label] }
views:
  - id: label
    title: How a label prints
    question: Who draws the label?
    include: { tags: [label] }
    direction: right
  - id: tour
    kind: walkthrough
    title: Follow a label
    question: What happens when a customer moves?
    view: label
    steps:
      - { title: A customer moves, text: They change the address on their account page., highlight: [shopper, account] }
      - { title: The label follows, text: The label service reads the new address., highlight: [labels] }
      - { title: The store prints it, highlight: [printer] }
`;

export async function seedPictures(t: TestApp, call: Call, people: { readonly ada: Person; readonly bob: Person; readonly sam: Person }, agent: (run: string) => Headers, bobs: (run: string) => Headers, space: string): Promise<void> {
  const { ada, bob, sam } = people;
  const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'PRC', title: 'The label shows the new address when a customer moves', owner: ada.email, body: BODY, labels: { size: 'S' } })) as { key: string };
  await t.ctx.db.query("update item_rows set state = 'building', class = 'in-progress' where org_id = $1 and key = $2", [DEFAULT_ORG, key]);
  const run = agent('run-pictures');
  await call(run, 'POST', `/items/${key}/hold`, { claim: 120 });
  await call(run, 'POST', `/items/${key}/ticks`, { criterion: 1, note: 'A test order for a customer who moved prints the new address.' });
  await call(run, 'POST', `/items/${key}/ticks`, { criterion: 2, note: 'The reprint of that order matches it.' });
  const asks: string[] = [];
  // Bob has his agent file them, so each page says who asked, and through what.
  const mine = await mcpAgent(t, bobs('run-asks'));
  for (const [title, body] of ASKS) asks.push(/BCN-\d+/.exec(await mine.call('vantage_write', { writes: [{ address: 'REQ', text: `---\ntitle: ${JSON.stringify(title)}\n---\n\n${body}\n` }] }))![0]);
  await call(agent('run-weigh'), 'POST', `/items/${asks[0]!}/align`, {
    verdict: 'fits',
    brief: '**Who asked:** a clerk who packs large parcels. **Is it true:** yes. An order holds one label, whatever its size. **Who else has it:** two other stores copy labels by hand. **The problem under it:** the shop does not know how many boxes an order has. **On the roadmap:** nothing plans it yet.',
  });
  const [store] = await t.ctx.db.query<{ key: string }>("select key from items where org_id = $1 and title = 'One price list for every store'", [DEFAULT_ORG]);
  for (const [name, type, body, says] of [...DRAWN, ...FILES.map((f) => [...f, {}] as const)]) {
    const r = await t.app.request(`/api/v1/items/${store!.key}/files?${new URLSearchParams({ name, ...says })}`, { method: 'POST', headers: { ...ada.headers, 'content-type': type, 'idempotency-key': crypto.randomUUID() }, body });
    if (r.status >= 300) throw new Error(`${name} did not attach: ${r.status} ${await r.text()}`);
  }
  await call(ada.headers, 'POST', `/items/${store!.key}/notes`, { text: 'It is up in store 12:\n\n![The board on the wall](board-live.svg)\n\nIt follows the plan:\n\n![The board we agreed on](price-board.html)' });
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Shop style', yaml: STYLE });
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Follow a label', yaml: TOUR });
  await seedAsked(call, bob, sam);
}

/** What the stores team is asked for: something to buy waits for Cy, and for the manager its asker names. */
const STORE_TYPES = `  labels: [{ name: manager, type: text, title: Your manager }, { name: cost, type: number, title: What it costs }]
  types:
    - { name: question, title: Question, nature: question, hint: You want an answer., answers: true }
    - { name: change, title: Change, nature: change, open: true, hint: "You want something new, or something that works another way." }
    - { name: buy, title: Something to buy, nature: change, hint: "You need a thing for your store that costs money.", asks: [manager, cost], approvers: [cy@example.com, "label:manager"] }
`;

/** Bob asks the stores team for something. He only files there, so his page is the request's public view, and Sam's is the whole of it. */
async function seedAsked(call: Call, bob: Person, sam: Person): Promise<void> {
  const { slug } = (await call(sam.headers, 'POST', '/workspaces', { name: 'Stores' })) as { slug: string };
  for (const [name, base, prefix] of [['Stores requests', 'request', 'STO'], ['Stores work', 'work-item', 'STW']] as const) await call(sam.headers, 'POST', `/workspaces/${slug}/documents`, { name, yaml: `title: ${name}\nkind:\n  prefix: ${prefix}\n  name: ${name}\n  base: ${base}\n${base === 'request' ? STORE_TYPES : ''}views: []\n` });
  const { key } = (await call(bob.headers, 'PUT', '/items', { kind: 'STO', title: 'Shelf labels in a larger print', labels: { type: 'change' }, body: 'Shoppers over sixty ask our clerks to read the price for them. It happens many times a day, most of all in the evening.' })) as { key: string };
  await call(sam.headers, 'POST', `/items/${key}/notes`, { text: 'The old printers cannot do this. Check how many stores still have one.', audience: 'team' });
  await call(sam.headers, 'POST', `/items/${key}/notes`, { text: 'We can do this. Do you need it on every shelf, or only on food?', audience: 'public' });
  await call(bob.headers, 'POST', `/items/${key}/notes`, { text: 'Only on food, to start.' });
  const work = (await call(sam.headers, 'PUT', '/items', { kind: 'STW', title: 'Food shelves get labels in a larger print' })) as { key: string };
  await call(sam.headers, 'POST', `/items/${key}/links`, { rel: 'proof', target: work.key });
  await call(sam.headers, 'POST', `/items/${key}/align`, { verdict: 'fits', brief: 'Clerks in two other stores say the same.' });
  await call(sam.headers, 'POST', `/items/${key}/move`, { to: 'accepted' });
  await call(sam.headers, 'POST', `/items/${key}/askers`, { person: 'dee@example.com' });
  await call(bob.headers, 'PUT', '/items', { kind: 'STO', title: 'A second card reader for the till', labels: { type: 'buy', manager: 'dee@example.com', cost: 240 }, body: 'On Saturdays the line at the till reaches the door. One reader is not enough.' });
}

/** What the stores team answers so often that it wrote it down. */
const STORE_HELP = `title: Help for stores
views:
  - {id: late, title: When a delivery is late, kind: doc, file: pages/late.md, line: 'Who to call, and what to tell your shoppers.'}
  - {id: labels, title: Print shelf labels, kind: doc, file: pages/labels.md, line: 'Pick the size, and print a shelf at a time.'}
  - {id: count, title: Count your stock, kind: doc, file: pages/count.md, line: 'What to close, and for how long.'}
`;
const STORE_PAGES = {
  'pages/late.md': '# When a delivery is late\n\nCall the depot after thirty minutes. Its number is on the wall by the back door.\n\n## Tell your shoppers\n\nPut the sign out, and say when the truck should come.\n',
  'pages/labels.md': '# Print shelf labels\n\nOpen the price list, pick a shelf, and press **Print**.\n\n## A larger print\n\nNew printers have a large size. Old ones do not.\n',
  'pages/count.md': '# Count your stock\n\nClose one shelf at a time. Start with the back room.\n',
};

/** What the stores team is asked for and what it plans, as Bob opens it: a stakeholder reads both and changes neither (VAN-3155). */
export async function seedStakeholder(call: Call, sam: Person, bob: Person, others: readonly Person[]): Promise<void> {
  const file = async (who: Person, kind: string, title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(who.headers, 'PUT', '/items', { kind, title, ...more })) as { key: string }).key;
  for (const [name, base, prefix] of [['Stores roadmap', 'roadmap-item', 'STR'], ['Stores plans', 'plan', 'STP']] as const) await call(sam.headers, 'POST', '/workspaces/stores/documents', { name, yaml: `title: ${name}\nkind: { prefix: ${prefix}, name: ${name}, base: ${base} }\nviews: []\n` });
  await call(sam.headers, 'PUT', '/workspaces/stores/members', { members: [{ who: bob.email, role: 'stakeholder' }] });
  const [cy, dee] = [others[0]!, others[1]!];
  const asks = [
    await file(cy, 'STO', 'Tell the store when a delivery is late', { labels: { type: 'change' }, body: 'We learn of it when the truck does not come.' }),
    await file(dee, 'STO', 'Count the stock without closing the store', { labels: { type: 'change' }, body: 'We close for a morning each month to count.' }),
    await file(cy, 'STO', 'Let two clerks share one till', { labels: { type: 'change' }, body: 'At noon one of them waits.' }),
  ];
  const road = async (title: string, body: string): Promise<string> => file(sam, 'STR', title, { body, owner: sam.email });
  const late = await road('A store knows of a late delivery an hour before', 'The truck reports where it is, and the store gets a message.');
  const count = await road('Stock is counted while the store is open', 'Clerks scan one shelf at a time.');
  await road('Every store prints its own price labels', 'No store waits for the weekly box.');
  for (const [ask, item] of [[asks[0]!, late], [asks[1]!, count]] as const) await call(sam.headers, 'POST', `/items/${ask}/links`, { rel: 'proof', target: item });
  const { document: help } = (await call(sam.headers, 'POST', '/workspaces/stores/documents', { name: 'Help for stores', yaml: STORE_HELP, pages: STORE_PAGES })) as { document: { slug: string } };
  await call(sam.headers, 'PATCH', '/workspaces/stores', { settings: { help: help.slug, mail: 'desk+stores@example.com' } });
  const plans = [await file(sam, 'STP', 'This month'), await file(sam, 'STP', 'Next month')];
  await call(sam.headers, 'PUT', '/items', { item: late, plan: plans[0]! });
  await call(sam.headers, 'PUT', '/items', { item: count, plan: plans[1]! });
  await call(sam.headers, 'POST', `/items/${plans[0]!}/move`, { to: 'running' });
}

/** What Dee, who leads Cy, asks of Cy in Cy's own space: one Cy has not answered, one under way, and one Cy declined (VAN-3155 point 19). */
export async function seedOwnDesk(call: Call, slug: string, cy: Person, dee: Person): Promise<void> {
  const ask = async (title: string, body: string): Promise<string> => ((await call(dee.headers, 'PUT', '/items', { kind: `${slug}/requests`, title, body, labels: { type: 'change' } })) as { key: string }).key;
  const taken = await ask('Show the new clerks how the stock room works', 'Two clerks start on Monday, and you know the room best.');
  const work = (await call(cy.headers, 'PUT', '/items', { kind: `${slug}/work`, title: 'Walk the new clerks through the stock room' })) as { key: string };
  await call(cy.headers, 'POST', `/items/${work.key}/links`, { rel: 'came-from', target: taken });
  await call(cy.headers, 'POST', `/items/${taken}/move`, { to: 'accepted' });
  const no = await ask('Run the Sunday stock count', 'The count is short of one person.');
  await call(cy.headers, 'POST', `/items/${no}/move`, { to: 'declined', note: 'I am away that Sunday. I can do the week after.' });
  await ask('Draw the shelf plan for the spring sale', 'The sale opens in three weeks. I need the plan before we order the signs.');
}

/** What Bob asked, for his one list of it: a draft he has not sent, one he sent and the request it became, one that is closed, and one he joined (VAN-3155 point 14). Eve writes in no space, so the list is her home. */
export async function seedRequestList(call: Call, sam: Person, bob: Person, eve: Person): Promise<void> {
  const draft = (who: Person, id: string, title: string, body: string): Promise<unknown> => call(who.headers, 'PUT', `/me/request-drafts/${id}`, { kind: 'STO', title, body, labels: { type: 'change' } });
  await draft(bob, 'draft-stock-room-key', 'Lend the stock room key by phone', 'The night clerk drives in to open one door.');
  await draft(bob, 'draft-late-till', 'Close the till later on Friday', 'The last hour is our best one.');
  await call(bob.headers, 'POST', '/me/request-drafts/draft-late-till/send', {});
  const { key } = (await call(bob.headers, 'PUT', '/items', { kind: 'STO', title: 'Print receipts on both sides', labels: { type: 'change' } })) as { key: string };
  await call(sam.headers, 'POST', `/items/${key}/move`, { to: 'declined', note: 'The printers we have print on one side only.' });
  await call(bob.headers, 'POST', '/items/STO-4/askers', {});
  const mine = (await call(eve.headers, 'PUT', '/items', { kind: 'STO', title: 'A bell at the back door', labels: { type: 'change' }, body: 'Drivers wait in the rain.' })) as { key: string };
  await call(sam.headers, 'POST', `/items/${mine.key}/notes`, { text: 'We fit it with the new lock next week.', audience: 'public' });
  await call(sam.headers, 'PUT', '/items', { item: mine.key, owner: sam.email });
  await call(sam.headers, 'POST', `/items/${mine.key}/move`, { ask: 'Your store has two back doors. Which one do the drivers use?' });
}

/** The Everyone area of the stores team (VAN-2033 point 11): Sam opens it and moves two documents in, so Eve, who is not in Stores, reads them and nothing else of it. */
export async function seedEveryone(call: Call, sam: Person): Promise<void> {
  await call(sam.headers, 'PUT', '/workspaces/stores/areas/Everyone', {});
  for (const [name, page, why] of [
    ['Opening hours', '# Opening hours\n\nEvery store opens at eight and closes at nine. On a holiday it opens at ten.\n', 'Every team plans around the hours'],
    ['How to reach a store', '# How to reach a store\n\nCall the number on the store list. At night, write to the store desk.\n', 'Every team calls the stores'],
  ] as const) {
    const { document } = (await call(sam.headers, 'POST', '/workspaces/stores/documents', { name, yaml: `title: ${name}\nviews:\n  - { id: main, title: ${name}, kind: doc, file: pages/main.md }\n`, pages: { 'pages/main.md': page } })) as { document: { id: string } };
    await call(sam.headers, 'POST', `/documents/${document.id}/move`, { workspace: 'stores-everyone', why });
  }
}
