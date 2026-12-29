/**
 * The preview hub's new program (preview-hub.ts calls it): Ember, written
 * from nothing with every wait in place, so exactly one epic may start and
 * the rest open behind it, step by step. One part of a later epic waits on
 * nothing, as a stray first job often does: it is free, and it is not where
 * the program begins.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Each epic and its parts; a part waits on the parts named `epic.part`, counted from 1. */
const EPICS: readonly { readonly title: string; readonly parts: readonly (readonly [title: string, ...waits: string[]])[] }[] = [
  {
    title: 'Every shop page reads one price list',
    parts: [['The price list holds one row for each product'], ['A price keeps the day it starts', '1.1'], ['The list answers in under a second', '1.1'], ['A wrong price is refused with the reason', '1.2'], ['A clerk sees who changed a price', '1.2', '1.4'], ['The old price files go away', '1.3', '1.5']],
  },
  {
    title: 'A shopper buys from their phone',
    parts: [['A shopper finds a product by its name', '1.3'], ['The basket keeps its price for an hour', '1.2', '2.1'], ['A shopper pays with one tap', '2.2'], ['The receipt lands in their mail', '2.3']],
  },
  {
    title: 'Tills read the same prices as the web shop',
    parts: [['A till reads the list at opening', '1.3'], ['A till keeps selling when the line drops', '3.1'], ['A changed price reaches a till in a minute', '3.1', '1.4']],
  },
  {
    title: 'An order is packed the day it is paid',
    parts: [['Draw the packing slip'], ['A paid order prints its slip', '4.1', '2.3'], ['Two orders to one address ship together', '4.2'], ['A missing product asks the shopper what to do', '4.2'], ['The packer closes an order with one scan', '4.3']],
  },
  {
    title: 'A shopper follows their parcel',
    parts: [['The carrier number is on the order', '4.5'], ['A late parcel tells the shopper first', '5.1'], ['A shopper moves the delivery day', '5.1']],
  },
  {
    title: 'A return refunds itself',
    parts: [['A shopper starts a return from the receipt', '2.4', '4.5'], ['The refund follows the first scan', '6.1'], ['A returned product goes back on the shelf', '6.1', '3.3']],
  },
  {
    title: 'The owner reads one page each morning',
    parts: [['Yesterday adds up from tills and web', '3.3', '2.4'], ['The page names what ran out', '7.1', '4.4'], ['A strange day is marked', '7.1']],
  },
];

export async function seedOrder(call: Call, ada: { readonly headers: Headers; readonly email: string }, space: string): Promise<void> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Ember work kind', yaml: 'title: Ember work\nkind: { prefix: EMB, name: Ember work, base: roadmap-item, parts: [EMB] }\nviews: []\n' });
  const file = async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'EMB', title, owner: ada.email, ...more })) as { key: string }).key;
  // The epics come first, so their keys read one to seven in the order they were thought of.
  const tops: string[] = [];
  for (const e of EPICS) tops.push(await file(e.title, { labels: { size: 'XL' }, body: '## Done when\n- A shopper sees it in every store.' }));
  const keys = new Map<string, string>();
  for (const [i, e] of EPICS.entries())
    for (const [j, [title]] of e.parts.entries()) keys.set(`${i + 1}.${j + 1}`, await file(title, { parent: tops[i], labels: { size: j % 3 ? 'M' : 'S' }, body: '## Done when\n- It works in every store.' }));
  for (const [i, e] of EPICS.entries())
    for (const [j, [, ...waits]] of e.parts.entries()) for (const on of waits) await call(ada.headers, 'POST', `/items/${keys.get(`${i + 1}.${j + 1}`)}/links`, { rel: 'waits-on', target: keys.get(on)! });
}
