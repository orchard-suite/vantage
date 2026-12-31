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

/** Beacon's pages that say things about themselves (VAN-3046): notes in a folder that gives them a date and who was there, a status page, a page about a person, one that took another's place, and one for agents. */
export async function seedPageFacts(call: Call, space: string, who: { readonly ada: string; readonly bob: string; readonly cy: string }): Promise<void> {
  const folder = async (name: string, template: string, parent?: string): Promise<string> => {
    const { id } = (await call('POST', `/workspaces/${space}/folders`, { name, ...(parent ? { parent } : {}) })) as { id: string };
    await call('PATCH', `/workspaces/${space}/folders/${id}`, { template });
    return id;
  };
  const page = (name: string, text: string, in_?: string): Promise<unknown> => call('POST', `/workspaces/${space}/documents`, { name, yaml: `title: ${name}\nviews:\n  - id: page\n    kind: doc\n    title: ${name}\n    text: |\n${text.split('\n').map((l) => `      ${l}`.trimEnd()).join('\n')}\n`, ...(in_ ? { folder: in_ } : {}) });
  const says = (slug: string, body: Record<string, unknown>): Promise<unknown> => call('PATCH', '/pages/fields', { document: `${space}/${slug}`, ...body });
  const meetings = await folder('Meetings', 'meeting-notes');
  await page('Price labels, week 12', '## What we said {#said}\n\nThree stores still print labels by hand. The new shelf labels reach them next week.\n\n## What we decided {#decided}\n\nA shelf never shows a price the till does not hold.\n\n## What happens next {#next}\n\nEach store tries one aisle before the whole floor.', meetings);
  await says('price-labels-week-12', { fields: { date: '2026-03-18', attendees: [who.ada, who.bob, who.cy, 'guest@example.com'], series: 'Price labels' } });
  const boards = await folder('Dashboards', 'dashboard');
  await page('Shelf labels at a glance', '## Where it stands {#stands}\n\nSeven of ten stores show the right price within a minute.', boards);
  await says('shelf-labels-at-a-glance', { fields: { status: 'On track', goals: [`${space}/prices-in-stores`] } });
  const people = await folder('People', 'person-page');
  await page('Working with Bob', '## What to ask them {#ask}\n\nHow a price travels from the shop to a shelf, and why a label is late.', people);
  await says('working-with-bob', { fields: { person: who.bob } });
  await page('Printing paper labels', '## Print them {#print}\n\nPrint every label before the store opens.');
  await says('printing-paper-labels', { replacedBy: `${space}/prices-in-stores` });
  await page('Rules for label agents', '## Before you change a label {#before}\n\nRead the price from the till first, and never print one twice.');
  await says('rules-for-label-agents', { agents: true });
}
