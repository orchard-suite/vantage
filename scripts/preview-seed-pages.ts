/**
 * The preview hub's page that shows live work and is out of date
 * (VAN-3047): it embeds a view, an item, a record, and a set of items, and
 * it names an item that was dropped after it was written. Runs last: the
 * items it files take numbers, and the guide's pictures name items by
 * theirs.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { refreshReasons } from '../packages/hub/src/pages/fresh.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

export async function seedPages(t: TestApp, call: Call, space: string): Promise<void> {
  const file = async (title: string, body: string): Promise<string> => ((await call('PUT', '/items', { kind: 'BCB', title, owner: 'me', body })) as { key: string }).key;
  const ready = await file('The till shows the price a shelf shows', '## Done when\n\n- A till and a shelf show one price for the same thing.\n');
  const paper = await file('Print paper labels each morning', '## Done when\n\n- Every store has its labels by 7 AM.\n');
  const [signed] = await t.ctx.db.query<{ ref: string }>("select r.prefix || '-' || lpad(d.number::text, 4, '0') as ref from decisions d join decision_registries r on r.id = d.registry_id where r.prefix = 'BEA' and d.title = 'Every release is signed'");
  if (!signed) throw new Error('no record says every release is signed');
  const text = [
    'Prices reach a store twice: once on the shelf, and once at the till. This page says how the two stay the same.',
    '',
    '## What we work on now {#now}',
    '',
    `![The next step](embed:${ready})`,
    '',
    `Until it ships, stores print their labels by hand (${paper}).`,
    '',
    '## What we hold to {#rules}',
    '',
    `![](embed:${signed.ref})`,
    '',
    '## How a price travels {#path}',
    '',
    '![From the shop to the shelf](embed:beacon/beacon-map#context)',
    '',
    '## Everything still open {#open}',
    '',
    '![Open price work](<embed:?kind: BCB state: open sort: age>)',
    '',
  ].join('\n');
  await call('POST', `/workspaces/${space}/documents`, { name: 'Prices in stores', yaml: 'title: Prices in stores\nviews:\n  - { id: prices, kind: doc, title: Prices in stores, file: pages/prices.md }\n', pages: { 'pages/prices.md': text } });
  await call('POST', `/items/${paper}/move`, { to: 'declined', note: 'The new shelf labels need no paper.' });
  // The hub's own run after a change waits for the burst to end; the page is read out of date from the start.
  await refreshReasons(t.ctx.db, DEFAULT_ORG);
}
