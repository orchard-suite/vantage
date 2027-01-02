/**
 * The preview hub's pieces of work that sit in an epic and in the product
 * (preview-hub.ts calls it), for the card that draws both: an epic whose
 * parts are shipped, under way, and to do, work outside it on the same
 * features, what comes before and after, and one begun that waits on another
 * a builder is on. The stand-in catalog answers
 * the features' names, guide pages, and product.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { createConversation } from '../packages/hub/src/sprout/store.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { seedWorked } from './preview-seed-stretches.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** The features the catalog holds, by key. */
const FEATURES: Readonly<Record<string, { readonly title: string; readonly guide?: string }>> = {
  'shop/shelf-tags': { title: 'Shelf price tags', guide: 'https://guide.example.com/shelf-tags' },
  'shop/till-prices': { title: 'Prices at the till' },
};
const [TAGS, TILL] = ['shop/shelf-tags', 'shop/till-prices'];

/** What the catalog answers a question about its features; nothing for any other. */
export function featuresAnswer(asked: { readonly sources: readonly { readonly blueprint: string; readonly clauses?: unknown }[]; readonly columns?: readonly string[] }): Response | undefined {
  const src = asked.sources[0];
  if (src?.blueprint !== 'sw_feature' && src?.blueprint !== 'sw_domain') return undefined;
  if (src.blueprint === 'sw_domain') return Response.json({ rows: [] });
  const said = JSON.stringify(src.clauses ?? '');
  const keys = Object.keys(FEATURES).filter((k) => !said.includes('"$key"') || said.includes(k));
  const cell = (k: string, c: string): unknown => ({ $key: k, title: FEATURES[k]!.title, status: 'released', since: '2026.10', surfaces: [], 'r:domain@$key': ['shop/prices'], 'r:domain': ['Prices'], 'r:domain.program': ['Acme Shop'], 'r:<-vantage_guide_page:features@url': FEATURES[k]!.guide ? [FEATURES[k]!.guide] : null })[c] ?? null;
  return Response.json({ rows: keys.map((k) => ({ key: k, values: (asked.columns ?? []).map((c) => cell(k, c)) })) });
}

const BODY = `A clerk scans a shelf tag with the store phone and sees whether its price is right. A wrong tag prints again from the same screen.

## Why
Clerks walk each aisle with a printed list and check every tag by eye. In the last audit one tag in twelve showed an old price, and a shopper found most of them first.

## Seen in use
- Store 4 found 31 old tags in one morning.
- Two clerks asked for it in the same week.
- The printed list is a day old when the store opens.

## Not in this
- Prices that change by the hour.
- Tags outside the store.

## Done when
- A scan says at once whether the tag is right.
- A wrong tag prints again with one press.
- A tag with no price says so, and names who can set it.
- It works in an aisle with no signal, and catches up after.
- (picture) The scan screen with a wrong tag on it.
- The clerks' guide shows the scan.

## For the agent
Read the price from the one price list. The printer's address is in the store's settings.
`;

const SHIPPED = ['Every store reads one price list', 'A tag prints on the shelf printer', 'A tag shows the unit price', 'A sale tag ends by itself at closing', 'A clerk finds a product by its barcode', 'Old tags leave the print line', 'A tag names its store', 'A store sees how many tags are old'];
const LATER = ['A clerk walks the aisle in the best order', 'A shopper reads a tag in large print', 'A tag that fails to print says why', 'A store manager sees tags by aisle', 'A new store gets every tag on its first day'];

export async function seedCrossing(t: TestApp, call: Call, ada: { readonly id: string; readonly headers: Record<string, string>; readonly email: string }): Promise<void> {
  const file = async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'PRC', title, owner: ada.email, ...more })) as { key: string }).key;
  const on = (feature: string, more: Record<string, string> = {}) => ({ type: 'story', feature, ...more });
  const epic = await file('Every price a shopper sees in a store is right', { labels: { type: 'story' } });
  const part = (title: string, labels: Record<string, string>, more: Record<string, unknown> = {}): Promise<string> => file(title, { parent: epic, labels, ...more });
  const shipped = await Promise.all(SHIPPED.map((x, i) => part(x, on(i % 3 ? TAGS! : TILL!))));
  const later = await Promise.all(LATER.map((x, i) => part(x, on(i % 2 ? TILL! : TAGS!))));
  const [scan, waiting, working, done] = [
    await part('A clerk scans a shelf tag and sees if its price is right', on(TAGS!, { priority: 'high' }), { body: BODY }),
    await part('A wrong tag prints again by itself', on(`${TAGS},${TILL}`, { priority: 'medium' }), { body: BODY }),
    await part('A tag shows when its price last changed', on(TAGS!), { body: BODY }),
    await part('A clerk prints one aisle of tags at a time', on(TAGS!), { body: BODY }),
  ];
  const more = await Promise.all(Array.from({ length: 11 }, (_, i) => file(`A shelf tag reads well in aisle ${i + 2}`, { labels: on(TAGS!) })));
  const onTags = on(TAGS!);
  const waits = (key: string, target: string): Promise<unknown> => call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'waits-on', target });
  await waits(scan, shipped[0]!);
  await waits(waiting, scan);
  await waits(waiting, later[2]!);
  await waits(later[3]!, waiting);
  const set = async (keys: readonly string[], state: string, cls: string): Promise<void> => void (await t.ctx.db.query("update item_rows set state = $2, class = $3, state_since = now() - make_interval(days => 1 + (abs(hashtext(key)) % 20)) where org_id = $4 and key = any($1::text[])", [keys, state, cls, DEFAULT_ORG]));
  for (const line of [1, 2, 3, 4, 6]) await call(ada.headers, 'POST', `/items/${done}/ticks`, { criterion: line, note: 'Seen in the store at opening' });
  await set([...shipped, ...more, done], 'done', 'done');
  await set([...later, scan, waiting], 'ready', 'not-started');
  await set([epic, working], 'building', 'in-progress');
  // Begun, and made to wait on the work a builder is on: its start stands, so it goes on by itself.
  const begun = async (title: string, target: string): Promise<void> => {
    const key = await part(title, { ...onTags, size: 'S' }, { body: BODY });
    await set([key], 'resting', 'in-progress');
    const [item] = await t.ctx.db.query<{ id: string }>('select id from item_rows where key = $1', [key]);
    const chat = await createConversation(t.ctx.db, { orgId: DEFAULT_ORG, userId: ada.id }, '', SHARED_HOST, undefined, undefined, { id: item!.id, works: 'start' });
    await seedWorked(t.ctx.db, chat.id, [{ ago: 290, minutes: 62, steps: [40, 16, 14, 18, 26, 12, 22, 8, 8, 6, 10, 14, 3], asked: 'Should a tag that fails twice ring at the desk?' }, { ago: 68, minutes: 23, steps: [18, 9, 14, 6, 2] }]);
    await t.ctx.db.query("update sprout_conversation_rows set state = 'done', ended_at = now() - interval '45 minutes', state_at = now() - interval '45 minutes' where id = $1", [chat.id]);
    await t.ctx.db.query("update item_rows set go = jsonb_build_object('by', $2::text, 'at', now() - interval '300 minutes', 'position', 1, 'seat', 'app-builder') where key = $1", [key, ada.id]);
    await waits(key, target);
    await t.ctx.db.query("update item_events set at = now() - interval '45 minutes' where item_id = $1 and type = 'linked' and data ->> 'rel' = 'waits-on'", [item!.id]);
  };
  await t.ctx.db.query("update item_rows set claim_agent = 'claude', claim_until = now() + interval '12 hours' where key = $1", [working]);
  await begun('A tag that fails twice asks a clerk for help', working);
}
