/** What answers a request before it is filed (VAN-3155): help pages that open one document to those who ask and nothing else, and matches that tell nothing a reader may not know. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { ViewOf } from '../web/views.ts';
import { move, note, put } from './write.ts';

const HELP = `title: Shop help
views:
  - {id: refunds, kind: doc, title: Get a refund, line: How a shopper gets money back., file: pages/refunds.md}
  - {id: hours, kind: doc, title: Opening hours, line: When the shop answers., file: pages/hours.md}
`;
const PAGES = { 'pages/refunds.md': '# Get a refund\n\nOpen the order and press Refund. The money comes back in three days.\n', 'pages/hours.md': '# Opening hours\n\nNine to five.\n' };
const LEDGER = 'title: Ledger\nviews:\n  - {id: margin, kind: doc, title: Refund margin, file: pages/margin.md}\n';
/** A depot whose requests name their bay, and whose repairs name who approves them; `secret` is the team's. */
const DEPOT = `title: Depot requests
kind:
  prefix: DEP
  name: Depot requests
  base: request
  labels:
    - { name: bay, type: choice, choices: [east, west], required: true, hint: Where it stands. }
    - { name: lead, type: text }
    - { name: by, type: date }
    - { name: secret, type: text }
  types:
    - { name: repair, title: A repair, nature: problem, asks: [bay, lead, by], approvers: ["label:lead"] }
views: []
`;

/** Ada runs the shop. Bob and Cy may ask it for things; Dee may not. */
const shop = world(async (t) => {
  const [ada, bob, cy, dee] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('dee')];
  const send = async (path: string, method: string, body: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(path, { method, headers: ada.headers, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body;
  };
  await send('/api/v1/workspaces', 'POST', { name: 'Shop' });
  await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: 'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n' });
  const help = ((await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: HELP, pages: PAGES }))['document'] as { slug: string }).slug;
  const ledger = ((await send('/api/v1/workspaces/shop/documents', 'POST', { yaml: LEDGER, pages: { 'pages/margin.md': '# Refund margin\n\nForty percent.\n' } }))['document'] as { slug: string }).slug;
  await send('/api/v1/workspaces/shop/members', 'PUT', { members: [{ who: 'bob@example.com', role: 'filer' }, { who: 'cy@example.com', role: 'filer' }] });
  // A space opens to its whole organization; this one names who may ask.
  await t.ctx.db.query("delete from filers where subject_kind = 'org'");
  await send('/api/v1/workspaces/shop', 'PATCH', { settings: { help } });
  return { ada, bob, cy, dee, help, ledger };
});

type Hub = Awaited<ReturnType<typeof shop>>;
const ask = async (t: Hub, who: { headers: Record<string, string> }, title: string, body = '') => t.json('/api/v1/requests/shop/answers', { method: 'POST', headers: who.headers, body: JSON.stringify({ title, body }) });
const keys = (r: { body: Record<string, unknown> }): string[] => (r.body['requests'] as { key: string }[]).map((x) => x.key);

describe('the help pages of a space', () => {
  test('open to everyone who may ask there, and nothing else of the space does, and close with the setting or the right to ask', async () => {
    const t = await shop();
    const { ada, bob, dee, help, ledger } = t.made;
    const b = await agent(t, bob.headers);
    const patch = (who: typeof ada, body: unknown) => t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: who.headers, body: JSON.stringify({ settings: body }) });
    const reads = async (): Promise<boolean> => !(await b.attempt('vantage_read', { address: `shop/${help}/pages/refunds.md` })).isError;
    expect(await b.call('vantage_read', { address: `shop/${help}/pages/refunds.md` })).toContain('three days');
    expect((await t.app.request(`/w/shop/${help}?view=refunds`, { headers: bob.headers })).status).toBe(200);
    for (const address of [`shop/${ledger}`, `shop/${ledger}/pages/margin.md`, 'shop']) expect((await b.attempt('vantage_outline', { address })).isError, address).toBe(true);
    expect(await b.call('vantage_find', { query: 'Forty percent' })).not.toContain('percent.');
    expect((await b.attempt('vantage_patch', { address: `shop/${help}/pages/refunds.md`, old: 'three days', new: 'a week' })).isError).toBe(true);
    expect((await (await agent(t, dee.headers)).attempt('vantage_read', { address: `shop/${help}` })).isError).toBe(true);
    // Only a document of its own, that holds pages, may be named, and only its owner names it.
    expect((await patch(ada, { help: 'no-such' })).status).toBe(400);
    expect((await patch(bob, { help: ledger })).status).toBeGreaterThanOrEqual(403);
    expect((await patch(ada, { help: null })).status).toBe(200);
    expect(await reads()).toBe(false);
    expect((await patch(ada, { help })).status).toBe(200);
    expect(await reads()).toBe(true);
    await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'filer' }] }) });
    await t.ctx.db.query("delete from filers where subject_id = $1", [bob.principal.userId]);
    expect(await reads()).toBe(false);
  });
});

describe('what answers a request', () => {
  test('a match never shows a private request or a word only the team reads, and shows an open one with its state, closed or not', async () => {
    const t = await shop();
    const { ada, bob, cy, dee } = t.made;
    let n = 0;
    const k = () => `k${n++}`;
    const file = async (title: string, body: string, more: object = {}) => (await put(t.ctx, bob.principal, { kind: 'ASK', title, body, labels: { type: 'change' }, ...more }, k())).key;
    const open = await file('Export the refund list to a spreadsheet', 'Finance reads it each month.');
    const secret = await file('Export the salary list to a spreadsheet', 'Payroll reads it.', { private: true });
    const closed = await file('Print gift receipts for a parcel', 'Shoppers ask for them.');
    await put(t.ctx, ada.principal, { item: open, body: 'Finance reads it each month.\n\n## For the agent\n\nThe zebra table holds the giraffe rows.' }, k());
    await note(t.ctx, ada.principal, open, 'Ask the zebra vendor about giraffe pricing.', k());
    await move(t.ctx, ada.principal, closed, { to: 'declined', note: 'We do not print.' }, k());

    const found = await ask(t, cy, 'Export a spreadsheet list');
    expect(keys(found)).toEqual([open]);
    expect((found.body['requests'] as object[])[0]).toMatchObject({ join: true, mine: false, asked: 1 });
    // Its own asker sees a private one; the space's team, who may tell nobody, does not.
    expect(keys(await ask(t, bob, 'Export the salary spreadsheet'))).toContain(secret);
    expect(keys(await ask(t, ada, 'Export the salary spreadsheet'))).not.toContain(secret);
    expect(keys(await ask(t, cy, 'zebra giraffe'))).toEqual([]);
    const over = await ask(t, cy, 'Print gift receipts');
    expect(keys(over)).toEqual([closed]);
    expect((over.body['requests'] as object[])[0]).toMatchObject({ join: false, cls: 'parked' });
    expect((over.body['requests'] as { state: string }[])[0]!.state).toMatch(/declined/i);
    expect((await ask(t, dee, 'Export a spreadsheet list')).status).toBe(403);
  });

  test('an agent gets the pages, the requests, and the notes a filing would get from one read that files nothing, and is told of a close one when it files', async () => {
    const t = await shop();
    const { ada, bob, cy, dee } = t.made;
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'Send a refund back to a gift card', labels: { type: 'change' } }, 'k1');
    const c = await agent(t, cy.headers);
    const long = `${'The refund that a shopper who paid with a gift card gets has to go back, in the end, to the very card that the shopper, or whoever gave it, paid with at the counter, '.repeat(3)}and no other.`;
    const said = await c.call('vantage_find', { query: `Refund a gift card\n\n${long}`, in: 'request/shop' });
    expect(said).toContain('[Get a refund](');
    expect(said).toContain('ASK-1 (Send a refund back to a gift card)');
    expect(said).toContain('reads hard');
    expect(await t.ctx.db.query('select 1 from item_rows')).toHaveLength(1);
    const filed = await c.call('vantage_write', { writes: [{ address: 'shop/shop-requests', text: `---\ntitle: Refund a gift card\nlabels: { type: change }\n---\n\n${long}` }] });
    expect(filed).toContain('close to it already: [ASK-1 (');
    for (const line of said.split('\n').filter((l) => l.includes('reads hard'))) expect(filed).toContain(line.trim());
    expect(await c.call('vantage_read', { address: 'request/shop' })).toContain('Opening hours');
    expect(await c.call('vantage_outline', { address: 'shop/work/shop-requests' })).toContain('"in": "request/shop"');

    // An agent whose person names no space finds the door by itself, and one who may ask nowhere is shown none.
    const a = await agent(t, ada.headers);
    await a.call('vantage_workspaces', { action: 'create', name: 'Depot', slug: 'depot' });
    await a.call('vantage_workspaces', { action: 'members', slug: 'depot', members: [{ who: 'cy@example.com', role: 'filer' }] });
    await a.call('vantage_write', { writes: [{ address: 'depot/requests', text: DEPOT }] });
    await t.ctx.db.query("delete from filers where subject_kind = 'org'");
    const doors = await c.call('vantage_read', { address: 'request' });
    expect(doors).toMatch(/request\/depot .*A repair[^]*request\/shop .*Question, Problem, Change/);
    expect(await (await agent(t, bob.headers)).call('vantage_read', { address: 'request' })).not.toContain('depot');
    expect(await (await agent(t, dee.headers)).call('vantage_outline', { address: 'request' })).toContain('no space takes a request');
    // What a filing needs comes with what answers it: a needed field, an approver, and one that may be left out.
    const needs = await c.call('vantage_find', { query: 'Mend the lift', in: 'request/depot' });
    expect(needs).toMatch(/bay \(required, one of: east, west\): Where it stands/);
    expect(needs).toMatch(/lead \(text\); repair needs it: the email of who approves/);
    expect(needs).toContain('  by (date)');
    expect(needs).not.toContain('secret');
    // The second request of one conversation is told nothing of order, which is the team's to set.
    expect(await c.call('vantage_write', { writes: [{ address: 'depot/requests', text: '---\ntitle: Mend the lift\nlabels: { type: repair, bay: east, lead: bob@example.com }\n---\n' }] })).not.toContain('stands apart');

    // Its team answers from the pages that fit, in one note its asker reads.
    const page = await t.app.request('/w/shop/work/ASK-1', { headers: { ...ada.headers, [PAGE_HEADER]: '1' } });
    const { view } = (await page.json()) as { view: ViewOf<'item'> };
    expect(view.ask?.help?.fits.map((x) => x.title)).toEqual(['Get a refund']);
  });
});
