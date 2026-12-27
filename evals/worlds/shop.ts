/**
 * The shop's hub: the program Shop under the department Commerce, with its
 * architecture diagram, its decision records and the standard they build,
 * its roadmap and work, and the platform team's space beside it. Ada
 * Example owns the shop and stewards its scope; the run's agent acts for
 * her. A hub admin sets the estate up, as one would.
 */
import type { Caller, CaseHub } from '../../scripts/eval-hub.ts';

const ARCHITECTURE = `title: Shop Architecture
nodes:
  - name: Shoppers
    type: users
  - name: Web App
    type: web
  - name: Shop API
    type: api
  - id: pricing
    name: Pricing Service
    type: service
    description: Works out the order total and the delivery fee
  - name: Orders DB
    type: database
    subtitle: Postgres
  - name: Order Events
    type: queue
  - name: Fulfilment Worker
    type: service
  - name: Carrier
    type: external
  - id: reports-job
    name: Nightly Reports
    type: job
    description: Reads the Orders DB directly today
relations:
  - { from: shoppers, to: web-app, label: shops, tags: [context, requests] }
  - { from: web-app, to: shop-api, label: calls, tags: [context, requests] }
  - { from: shop-api, to: pricing, label: asks the total, tags: [requests] }
  - { from: shop-api, to: orders-db, label: writes orders, kind: data, tags: [requests, data] }
  - { from: shop-api, to: order-events, label: publishes, kind: async, tags: [requests, data] }
  - { from: order-events, to: fulfilment-worker, label: wakes, kind: async, tags: [data] }
  - { from: fulfilment-worker, to: carrier, label: books delivery, tags: [context, data] }
  - { from: reports-job, to: orders-db, label: reads orders, kind: data, tags: [data] }
views:
  - id: context
    title: Context
    question: Who uses the shop, and what does it reach?
    include: { tags: [context] }
  - id: requests
    title: Requests
    question: What happens when a shopper orders?
    include: { tags: [requests] }
  - id: data
    title: Data
    question: Where do orders live, and who reads them?
    include: { tags: [data] }
`;

const SCOPES = `source: hub
scopes:
  - id: commerce
    name: Commerce
    kind: department
    steward: lead@example.com
  - id: shop
    name: Shop
    kind: program
    parent: commerce
    steward: ada@example.com
workspaces:
  shop: { owner: shop, level: internal }
  platform: { owner: commerce, level: internal }
`;

/** What a case changes about the shop it starts in. */
export interface ShopOptions {
  /** The body of the work item "Cache the price list", left open with nobody on it; Bob holds it and works it when absent. */
  readonly cache?: string;
}

/** The key the hub answered a write with. */
export const keyOf = (answer: string): string => {
  const key = /\b([A-Z][A-Z0-9]{1,11}-\d+)\b/.exec(answer)?.[1];
  if (!key) throw new Error(`the hub answered no key: ${answer.slice(0, 200)}`);
  return key;
};

/** An item's text: its title, its labels, and its body. */
export const item = (title: string, opening: string, labels: Readonly<Record<string, string>> = {}): string =>
  ['---', `title: ${title}`, ...(Object.keys(labels).length ? ['labels:', ...Object.entries(labels).map(([k, v]) => `  ${k}: ${v}`)] : []), '---', opening, ''].join('\n');

/**
 * Puts work in a plan its person makes in their own space, so the world's
 * horizon is worked out as the hub works it out (VAN-3211): a running plan
 * makes its work now, a draft next. The plan sits in the person's own space
 * so it takes none of the keys a case names. Answers the plan's key.
 */
export async function plan(hub: CaseHub, who: Caller, title: string, keys: readonly string[], runs: boolean): Promise<string> {
  const own = (await hub.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1 and disabled_at is null limit 1", [who.userId]))[0]?.slug;
  if (!own) throw new Error(`${who.email} has no space of their own to plan in`);
  const key = keyOf(await who.call('vantage_write', { writes: [{ address: `${own}/work/plans`, text: item(title, 'The work its person put in order.') }] }));
  for (const k of keys) await who.call('vantage_item', { actions: [{ item: k, plan: key }] });
  if (runs) await who.call('vantage_item', { actions: [{ item: key, move: 'running' }] });
  return key;
}

/** An accepted record's text. */
export const record = (title: string, category: number, body: { context: string; decision: string; position?: string; governs?: readonly string[] }): string =>
  [
    '---',
    `title: ${title}`,
    'status: accepted',
    `category: ${category}`,
    'decided: 2026-09-01',
    'deciders: [ada@example.com]',
    // What its person said: the seed writes as her agent, and a Decision an agent brings into force carries her words (VAN-0015).
    `said: [${JSON.stringify(body.decision)}]`,
    ...(body.governs ? ['governs:', ...body.governs.map((g) => `  - ${g}`)] : []),
    ...(body.position ? ['position:', `  line: ${body.position}`, '  binding: must', '  binds: [people, agents]'] : []),
    '---',
    '',
    '## Context',
    '',
    body.context,
    '',
    '## Decision',
    '',
    body.decision,
    '',
    '## Consequences',
    '',
    '### Benefits',
    '',
    'One place to look, and one team to ask.',
    '',
    '### Costs',
    '',
    'A change crosses that one place.',
    '',
    '## Alternatives considered',
    '',
    '### Leave it to each team',
    '',
    'Teams drift apart, and nobody can say what is true.',
    '',
  ].join('\n');

/** The keys the shop's items took, in the order they were filed. */
export interface Shop {
  readonly lead: Caller;
  readonly bob: Caller;
  /** "Checkout shows prices at once": on the roadmap, building. */
  readonly checkout: string;
  /** "Shoppers can save a cart": on the roadmap, planned for next. */
  readonly cart: string;
  /** "Cache the price list": work, part of the checkout outcome, held by Bob. */
  readonly cache: string;
  /** "Every program ships through one pipeline": the platform's roadmap. */
  readonly pipeline: string;
}

/** Makes the shop's hub, and answers its people and the keys its items took. */
export async function shop(hub: CaseHub, ada: Caller, opts: ShopOptions = {}): Promise<Shop> {
  const lead = await hub.as('lead', { admin: true });
  const bob = await hub.as('bob');
  await lead.call('vantage_workspaces', { action: 'create', name: 'Shop', slug: 'shop' });
  await lead.call('vantage_workspaces', { action: 'create', name: 'Platform', slug: 'platform' });
  for (const slug of ['shop', 'platform']) await lead.call('vantage_workspaces', { action: 'members', slug, members: [{ who: ada.email, role: 'author' }, { who: bob.email, role: 'author' }] });
  await lead.call('vantage_workspaces', { action: 'owner', slug: 'shop', owner: ada.email });
  await lead.call('vantage_write', { writes: [{ address: 'scopes', text: SCOPES }], message: 'The estate' });
  await ada.call('vantage_write', { writes: [{ address: 'shop/shop', text: ARCHITECTURE }], message: 'The shop as it runs' });
  await ada.call('vantage_registries', { action: 'create', workspace: 'shop', prefix: 'SHOP', name: 'Shop decisions' });
  await lead.call('vantage_registries', { action: 'create', workspace: 'platform', prefix: 'ACME', name: 'Acme Platform decisions' });
  await ada.call('vantage_write', {
    writes: [
      { address: 'SHOP', text: record('Run the shop on one Kubernetes cluster', 1, { context: 'The shop ran on three clusters, each set up by hand.', decision: 'The shop runs on one Kubernetes cluster.' }) },
      { address: 'SHOP', text: record('Orders live in Postgres', 3, { context: 'Orders were kept in two stores that drifted apart.', decision: 'Orders live in one Postgres database, the Orders DB.', position: 'Every store has one owning service, and only it writes there', governs: ['shop/shop box orders-db'] }) },
      { address: 'SHOP', text: record('The web app talks only to the Shop API', 2, { context: 'The web app called three back-end services, each with its own sign-in.', decision: 'The web app reaches the back end only through the Shop API.', position: 'The web app reaches the back end only through the Shop API', governs: ['shop/shop box web-app', 'shop/shop box shop-api'] }) },
    ],
    message: 'The shop as decided',
  });
  await ada.call('vantage_write', {
    writes: [
      { address: 'shop/shop-roadmap', text: 'title: Shop roadmap\nkind:\n  name: Shop roadmap\n  base: roadmap-item\n  labels:\n    - { name: size, type: choice, choices: [XS, S, M, L, XL] }\n  parts: [shop/shop-work]\nviews: []\n' },
      { address: 'shop/shop-work', text: 'title: Shop work\nkind:\n  name: Shop work\n  base: work-item\nviews: []\n' },
    ],
    message: 'How the shop tracks work',
  });
  await lead.call('vantage_write', {
    writes: [
      { address: 'platform/platform-roadmap', text: "title: Platform roadmap\ndescription: The platform's commitments. An item is added here only from an accepted ACME decision record that says the platform owes it, and it links that record.\nkind:\n  name: Platform roadmap\n  base: roadmap-item\n  parts: [shop/shop-roadmap]\nviews: []\n" },
      { address: 'platform/platform-milestones', text: 'title: Platform milestones\nkind:\n  name: Platform milestones\n  base: milestone\nviews: []\n' },
    ],
    message: 'How the platform tracks its commitments',
  });
  const checkout = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Checkout shows prices at once', 'Shoppers see their order total as soon as the cart page opens.\n\n## Done when\n- The cart page shows the order total in under 300 ms at the 95th percentile.', { size: 'M' }) }] }));
  const cart = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-roadmap', text: item('Shoppers can save a cart', "A shopper's cart is still there when they come back.", { size: 'S', priority: 'high' }) }] }));
  const cache = keyOf(await ada.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item('Cache the price list', opts.cache ?? 'The price list is read from a cache, so checkout never waits on the database.') }] }));
  await ada.call('vantage_item', { actions: [{ item: cache, link: { rel: 'part-of', target: checkout } }] });
  if (opts.cache === undefined) {
    await ada.call('vantage_item', { actions: [{ item: cache, hold: bob.email }] });
    await bob.call('vantage_item', { actions: [{ item: cache, move: 'doing' }] });
  }
  const pipeline = keyOf(await lead.call('vantage_write', { writes: [{ address: 'platform/work/platform-roadmap', text: item('Every program ships through one pipeline', 'Every program lands and releases the same way.') }] }));
  // What is now runs in a plan: the cache, and with it the checkout it is part of, and the pipeline.
  await plan(hub, ada, 'Sprint 1', [cache], true);
  await plan(hub, lead, 'Platform sprint', [pipeline], true);
  return { lead, bob, checkout, cart, cache, pipeline };
}

const SPINE = 'title: Spine\nviews:\n  - { id: spine, kind: doc, title: The Spine, file: pages/spine.md }\n';

/** What `lines` adds to the shop: the records its spine cites, and the kind its requests are filed in. */
export interface ShopLines {
  /** "Orders and prices go through the Shop API": accepted. */
  readonly api: string;
  /** "Search shows what the catalog holds": accepted. */
  readonly search: string;
  /** The address requests are filed at. */
  readonly requests: string;
}

/** Gives the shop the lines an ask is weighed against: two more accepted records, the spine that cites them, and a front door for requests. */
export async function lines(ada: Caller): Promise<ShopLines> {
  const write = async (text: string): Promise<string> => keyOf(await ada.call('vantage_write', { writes: [{ address: 'SHOP', text }], message: 'What the shop decided' }));
  const api = await write(
    record('Orders and prices go through the Shop API', 2, {
      context: 'Two pages once read prices from the database and showed different prices for one product.',
      decision: 'Every order and every price in the shop is read through the Shop API, never straight from a database. A page that needs a price asks the API for it.',
      position: 'Every order and every price is read through the Shop API, never straight from a database',
    }),
  );
  const search = await write(
    record('Search shows what the catalog holds', 2, {
      context: 'Search results once showed stock counts copied from a nightly file, and they were often wrong.',
      decision: 'Search results show only what the catalog holds about a product: its name, its photos, and its place.',
      position: 'Search results show only what the catalog holds about a product',
    }),
  );
  await ada.call('vantage_write', {
    writes: [
      { address: 'shop/spine', text: SPINE },
      { address: 'shop/spine/pages/spine.md', text: `# The shop's spine\n\n## Blocks\n\n- **The catalog.** Products, photos, and search.\n- **The Shop API.** Orders and prices.\n\n## Seams\n\n- **Reads go through the API.** Every order and every price is read through the Shop API, never straight from a database (${api}).\n- **Search shows the catalog.** Search results show only what the catalog holds (${search}).\n` },
    ],
    message: 'The blocks and the seams',
  });
  await ada.call('vantage_write', { writes: [{ address: 'shop/shop-requests', text: 'title: Shop requests\nkind:\n  name: Shop requests\n  base: request\nviews: []\n' }], message: 'The front door' });
  return { api, search, requests: 'shop/work/shop-requests' };
}
