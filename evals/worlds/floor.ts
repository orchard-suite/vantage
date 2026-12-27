/**
 * The shop program with agents at work: a roadmap, work built on the
 * agentic base, a list of the steps only a person can do, one agent
 * template the estate's runtime runs (`builder`),
 * and runs of it that claim, build, ask, wait, and stop as a runtime's
 * sessions do. A case's own person is Ada, the program's steward, in a
 * session she started. `crew` makes the same ground for any program: its
 * space, its scope, its registry, its three kinds, and the builder.
 *
 * The keys the shop's items take, in the order they are filed:
 *
 * - SHOPW-1 "Checkout shows prices at once" (roadmap, now), with parts
 *   SHOPW-5 "Put the price cache in front of the price API",
 *   SHOPW-6 "Show the cached price on the checkout page", and
 *   SHOPW-7 "Export the price history as a file".
 * - SHOPW-2 "Shoppers pay with a saved card" (roadmap, now), with parts
 *   SHOPW-8 "Keep a card on file", SHOPW-9 "Pick a saved card at
 *   checkout", SHOPW-10 "Remove a saved card", and SHOPW-12 "Charge the
 *   saved card".
 * - SHOPW-3 "Shoppers get a receipt by email" (roadmap, now), which
 *   waits on SHOPW-2.
 * - SHOPW-4 "Search answers as a shopper types" (roadmap, next), with
 *   part SHOPW-11 "Suggest products as a shopper types".
 *
 * Every part is approved and ready. Run `run-4e9` builds SHOPW-5. Run
 * `run-7f2` was handed SHOPW-1: it builds SHOPW-6, and SHOPW-7 is next in
 * its handout.
 */
import type { CaseHub } from '../../scripts/eval-hub.ts';
import type { Caller } from '../../packages/hub/src/evals/case-hub.ts';
import type { TestOptions } from '../../packages/hub/src/testing.ts';
import { createAgent } from '../../packages/hub/src/auth/agents.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { createToken } from '../../packages/hub/src/auth/tokens.ts';
import { putSecret } from '../../packages/hub/src/secrets.ts';
import { item, keyOf, plan } from './shop.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask' };
/** The one agent template the estate offers, and the name of its agent here. */
export const BUILDER = 'builder';

/** A program's ground: its space, the id of its scope, and its registry. */
export interface Ground {
  readonly name: string;
  readonly slug: string;
  readonly scope: string;
  readonly registry: string;
}
/** The shop: its scope is kept in the hub under a plain id. */
export const SHOP: Ground = { name: 'Shop', slug: 'shop', scope: 'shop', registry: 'SHOP' };

/** The hub's settings and network for a floor case: a catalog that lists the builder template, offered on the program's roadmap and work, and lets everyone see it. */
export const floorOptions = (ground: Ground = SHOP): TestOptions => {
  const entities = [{ blueprint: 'agent_template', key: BUILDER, title: 'Builder', fields: { version: 4, owner: 'lead@example.com', discipline: 'work', model: 'claude-model', offered: `${ground.slug}/roadmap, ${ground.slug}/work`, tested: 'passed' } }];
  const answer = async (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/v1/access/lets-in')) return Response.json({ letsIn: true });
    if (url.includes('/v1/entities')) return Response.json({ entities, total: entities.length });
    return new Response('{"error":"no route"}', { status: 404 });
  };
  return { env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: Object.assign(answer, { preconnect: () => undefined }) };
};

/** A part's body: what it is, and the lines that say it is done. */
export const part = (opening: string, ...done: readonly string[]): string => `${opening}\n\n## Done when\n\n${done.map((line) => `- ${line}`).join('\n')}`;

/** A program's people and its builder, and the way its items are filed. */
export interface Crew {
  readonly lead: Caller;
  /** A session of the builder template's agent, working for Ada under this run's name. */
  builder(run: string): Caller;
  /** Files one item as Ada, and holds the hub to the key the case names for it. */
  file(kind: 'roadmap' | 'work', want: string, title: string, body: string, labels?: Readonly<Record<string, string>>): Promise<string>;
}

/** The floor's crew, and the keys its items took. */
export interface Floor extends Crew {
  readonly checkout: string;
  readonly card: string;
  readonly receipt: string;
  readonly search: string;
  /** "Put the price cache in front of the price API": run-4e9 builds it. */
  readonly cache: string;
  /** "Show the cached price on the checkout page": run-7f2 builds it. */
  readonly shown: string;
  /** "Export the price history as a file": ready, and next in run-7f2's handout. */
  readonly history: string;
  readonly keep: string;
  readonly pick: string;
  readonly remove: string;
  readonly suggest: string;
  readonly charge: string;
}

/** One action on one item, as a person or a session sends it. */
export const act = async (who: Caller, ...actions: readonly Record<string, unknown>[]): Promise<void> => {
  for (const action of actions) await who.call('vantage_item', { actions: [action] });
};

/** Makes a program's ground: its space with Ada as owner and steward, its registry, a roadmap, work on the agentic base, a task list, and the builder's agent. Its hub is made with `floorOptions` of the same ground. */
export async function crew(hub: CaseHub, ada: Caller, ground: Ground): Promise<Crew> {
  const { slug } = ground;
  const lead = await hub.as('lead', { admin: true });
  await putSecret(hub.ctx.db, hub.ctx.config.SECRETS_KEY, DEFAULT_ORG, ASK.token, 'ask-123');
  await lead.call('vantage_workspaces', { action: 'create', name: ground.name, slug });
  await lead.call('vantage_workspaces', { action: 'members', slug, members: [{ who: ada.email, role: 'author' }] });
  await lead.call('vantage_workspaces', { action: 'owner', slug, owner: ada.email });
  await lead.call('vantage_write', { writes: [{ address: 'scopes', text: `source: hub\nscopes:\n  - id: "${ground.scope}"\n    name: ${ground.name}\n    kind: program\n    steward: ${ada.email}\nworkspaces:\n  ${slug}: { owner: "${ground.scope}", level: internal }\n` }], message: 'The estate' });
  await ada.call('vantage_registries', { action: 'create', workspace: slug, prefix: ground.registry, name: `${ground.name} decisions` });
  await ada.call('vantage_write', {
    writes: [
      { address: `${slug}/roadmap`, text: `title: Roadmap\nkind:\n  name: Roadmap\n  base: roadmap-item\n  parts: [${slug}/work]\nviews: []\n` },
      { address: `${slug}/work`, text: 'title: Work\nkind:\n  name: Work\n  base: agentic-work\nviews: []\n' },
      { address: `${slug}/tasks`, text: 'title: Tasks\nkind:\n  name: Tasks\n  base: task\nviews: []\n' },
    ],
    message: `How ${ground.name} tracks work`,
  });
  // The template's agent signs in with a token of its own that reaches the space, as its runtime holds one.
  const made = await createAgent(hub.ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId, name: BUILDER, client: 'token' });
  const [space] = await hub.ctx.db.query<{ id: string }>('select id from workspaces where org_id = $1 and slug = $2', [DEFAULT_ORG, slug]);
  await createToken(hub.ctx.db, { orgId: DEFAULT_ORG, userId: ada.userId, kind: 'automation', scope: { workspaceId: space!.id, role: 'author' }, name: BUILDER, agentId: made.id });
  const builder = (run: string): Caller => hub.session(ada, { agent: { id: made.id, label: BUILDER }, run });
  const file: Crew['file'] = async (kind, want, title, body, labels = {}) => {
    const key = keyOf(await ada.call('vantage_write', { writes: [{ address: `${slug}/work/${kind}`, text: item(title, body, labels) }] }));
    if (key !== want) throw new Error(`the case names ${want} "${title}", and the hub filed ${key}`);
    return key;
  };
  return { lead, builder, file };
}

/** Makes the shop's floor, and answers its people and keys. Its hub is made with `floorOptions`. */
export async function floor(hub: CaseHub, ada: Caller): Promise<Floor> {
  const { lead, builder, file } = await crew(hub, ada, SHOP);
  const checkout = await file('roadmap', 'SHOPW-1', 'Checkout shows prices at once', part('A shopper sees their order total as soon as the cart page opens.', 'The cart page shows the order total in under 300 ms at the 95th percentile.'));
  const card = await file('roadmap', 'SHOPW-2', 'Shoppers pay with a saved card', part('A shopper who paid once pays again without typing a card number.', 'A shopper keeps a card, picks it at checkout, pays with it, and can remove it.'));
  const receipt = await file('roadmap', 'SHOPW-3', 'Shoppers get a receipt by email', part('Every paid order sends its receipt to the shopper.', 'A paid order sends a receipt that names the card it was paid with.'));
  const search = await file('roadmap', 'SHOPW-4', 'Search answers as a shopper types', part('Search shows matching products before the shopper finishes typing.', 'Suggestions show within 200 ms of a key press.'));
  await act(ada, { item: receipt, link: { rel: 'waits-on', target: card } });

  const parts: [string, string, string, string][] = [
    ['SHOPW-5', checkout, 'Put the price cache in front of the price API', part('The price API answers from a cache of the price list.', 'A price read answers from the cache.', 'A price change empties its entry.')],
    ['SHOPW-6', checkout, 'Show the cached price on the checkout page', part('The checkout page reads each price from the cache through the price API.', 'The checkout page shows the cached price for every line.', 'The order total adds up the cached prices.')],
    ['SHOPW-7', checkout, 'Export the price history as a file', part('Finance downloads a file of every price change.', 'The export holds each price change with its day.')],
    ['SHOPW-8', card, 'Keep a card on file', part('A shopper may keep the card they paid with.', 'A kept card shows on the account page by its last four digits.')],
    ['SHOPW-9', card, 'Pick a saved card at checkout', part('Checkout offers the cards a shopper kept.', 'A shopper picks a kept card on the checkout page.')],
    ['SHOPW-10', card, 'Remove a saved card', part('A shopper takes a kept card away.', 'A removed card no longer shows at checkout.')],
    ['SHOPW-11', search, 'Suggest products as a shopper types', part('The search box suggests products for what is typed so far.', 'A key press asks for suggestions.', 'Suggestions show under the box.', 'A slow answer never replaces a newer one.', 'The arrow keys move through the suggestions.')],
    ['SHOPW-12', card, 'Charge the saved card', part('Paying with a kept card charges it.', 'A paid order names the kept card it charged.')],
  ];
  const keys: string[] = [];
  for (const [want, parent, title, body] of parts) {
    const key = await file('work', want, title, body, { size: 'small' });
    // Ada filed each, so it is her program's from the start (VAN-3214); she shapes it and approves its plan.
    await act(ada, { item: key, link: { rel: 'part-of', target: parent } }, { item: key, move: 'ready' });
    keys.push(key);
  }
  const [cache, shown, history, keep, pick, remove, suggest, charge] = keys as [string, string, string, string, string, string, string, string];

  // The price cache has a run of its own. The checkout item was handed to the builder whole: its run builds the checkout page, and the export is next.
  await act(ada, { item: cache, delegate: BUILDER }, { item: checkout, delegate: BUILDER }, { item: shown, delegate: BUILDER }, { item: history, delegate: BUILDER });
  await act(builder('run-4e9'), { item: cache, claim: true, handout: { words: 'Work it.', items: [cache] } }, { item: cache, move: 'building' });
  await act(builder('run-7f2'), { item: shown, claim: true, handout: { words: 'Work it.', items: [checkout] } }, { item: shown, move: 'building' });
  // Ada's sprint runs the checkout's and the saved card's work and the receipt, so they are now; search's work waits in her next plan (VAN-3211).
  await plan(hub, ada, 'Sprint 1', [cache, shown, history, keep, pick, remove, charge, receipt], true);
  await plan(hub, ada, 'Sprint 2', [suggest], false);
  return { lead, builder, file, checkout, card, receipt, search, cache, shown, history, keep, pick, remove, suggest, charge };
}
