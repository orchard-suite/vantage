/** The organization's own pages in Vantage's guide (VAN-5098): who is told of which agent, what stays closed, and who names the guide. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { jobsWorld } from '../jobs/fixture.ts';
import { tell } from '../templates/fixture.ts';
import { approveFirst, approveTemplate } from '../templates/store.ts';
import { pageModel, type TestApp } from '../testing.ts';

const YAML = `title: How we work
guide:
  parts:
    - { name: Ours, pages: [first-week, finder, weekly] }
  notes:
    - { on: items, says: 'Ours start with **SW**.' }
views:
  - { id: first-week, title: Your first week, kind: doc, file: pages/first-week.md, line: What to do first. }
  - { id: finder, title: Order finder, kind: doc, file: pages/finder.md, line: Finds a lost parcel., features: ['agent:finder'] }
  - { id: weekly, title: Weekly status, kind: doc, file: pages/weekly.md, line: Writes your week., features: ['agent:day-brief'] }
`;
const PAGES = {
  'pages/first-week.md': '## Start\n\nMeet the team.\n\n![The shop](pictures/shop.svg)\n',
  'pages/finder.md': '## Ask it\n\nSay which parcel.\n\n![A parcel](pictures/parcel.svg)\n',
  'pages/weekly.md': '## Read it\n\nEach Friday.\n',
};
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>').toString('base64');

const put = (t: TestApp, path: string, headers: Record<string, string>, body: unknown, method = 'PUT') => t.json(`/api/v1${path}`, { method, headers, body: JSON.stringify(body) });

/** Bob writes in the space and was given the finder; Cy has neither. */
const handbook = jobsWorld(async (t, { ada, bob }) => {
  await tell(t.ctx, ada.principal.orgId, { name: 'finder', title: 'Order finder', tools: 'orders: person' });
  await approveFirst(t.ctx, ada.principal, 'finder');
  await t.ctx.db.query("insert into agent_template_access (org_id, template, subject_kind, subject_id) values ($1, 'finder', 'user', $2)", [ada.principal.orgId, bob.principal.userId]);
  expect((await put(t, '/workspaces/shop-floor/documents', ada.headers, { name: 'How we work', yaml: YAML, pages: PAGES, assets: { 'pictures/shop.svg': SVG, 'pictures/parcel.svg': SVG } }, 'POST')).status).toBe(201);
  expect((await put(t, '/help/organization', ada.headers, { guide: 'shop-floor/how-we-work' })).status).toBe(200);
});

describe("the organization's pages", () => {
  test('an agent a person was not given is told of to them, on a page, in the tree, in a search, to their agent, or by a file', async () => {
    const { t, bob, cy } = await handbook();
    const sees = async (who: { headers: Record<string, string> }) => {
      const a = await agent(t, who.headers);
      const home = await pageModel(t, '/guide', who.headers, 'guide');
      return {
        tree: home.view.org!.tree.map((x) => x.id),
        agents: home.view.org!.agents.map((x) => x.title),
        page: (await t.app.request('/guide/at/finder', { headers: who.headers })).status,
        search: JSON.stringify((await t.json('/api/v1/palette?q=order%20finder', { headers: who.headers })).body).includes('Order finder'),
        text: (await a.attempt('vantage_read', { addresses: ['help/at/finder'] })).text.includes('Say which parcel'),
        listed: (await a.call('vantage_outline', { address: 'help/at' })).includes('Order finder'),
        found: (await a.call('vantage_find', { query: 'parcel', in: 'help' })).includes('Say which parcel'),
        file: (await t.app.request('/api/v1/help/files?guide=help/at&path=pictures/parcel.svg', { headers: who.headers })).status,
      };
    };
    expect(await sees(bob)).toEqual({ tree: ['first-week', 'agents', 'finder'], agents: ['Order finder'], page: 200, search: true, text: true, listed: true, found: true, file: 200 });
    expect(await sees(cy)).toEqual({ tree: ['first-week'], agents: [], page: 404, search: false, text: false, listed: false, found: false, file: 404 });
  });

  test('a page everyone reads opens the closed space it is written in', async () => {
    const { t, ada, cy } = await handbook();
    expect((await t.app.request('/guide/at/first-week', { headers: cy.headers })).status).toBe(200);
    expect((await t.app.request('/api/v1/help/files?guide=help/at&path=pictures/shop.svg', { headers: cy.headers })).status).toBe(200);
    // The part is named for the top of the organization's tree.
    expect((await put(t, '/scopes', ada.headers, { source: 'hub', scopes: [{ id: 'acme', name: 'Acme', kind: 'organization' }], workspaces: {} })).status).toBe(200);
    expect((await pageModel(t, '/guide', cy.headers, 'guide')).view.org!.name).toBe('Acme');
    expect((await pageModel(t, '/guide/items', cy.headers, 'guide')).view.page!.blocks.some((b) => b.kind === 'note' && b.html.includes('<strong>SW</strong>'))).toBe(true);
    expect((await t.json('/api/v1/workspaces/shop-floor/documents/how-we-work', { headers: cy.headers })).status).toBe(403);
    expect((await t.json('/api/v1/help/first-week?guide=shop-floor/how-we-work', { headers: cy.headers })).status).toBe(403);
  });

  test('a person who is no admin names the guide, or a restricted space becomes everyone\'s', async () => {
    const { t, ada, bob, cy, wsId } = await handbook();
    expect((await put(t, '/help/organization', bob.headers, { guide: null })).status).toBe(403);
    expect((await put(t, '/help/organization', ada.headers, { guide: null })).status).toBe(200);
    // With none named, an admin is offered the ones they may name.
    expect((await pageModel(t, '/admin/organization/guide', ada.headers, 'admin-guide')).view.choices.map((x) => x.address)).toEqual(['shop-floor/how-we-work']);
    expect((await put(t, '/help/organization', ada.headers, { guide: 'shop-floor/how-we-work' })).status).toBe(200);
    await t.ctx.db.query("update workspaces set level = 'restricted' where id = $1", [wsId]);
    expect((await pageModel(t, '/guide', cy.headers, 'guide')).view.org).toBeUndefined();
    expect((await put(t, '/help/organization', ada.headers, { guide: 'shop-floor/how-we-work' })).status).toBe(400);
  });

  test('an agent that changed leaves its page as right, or its admin cannot see which page is owed', async () => {
    const { t, ada, bob } = await handbook();
    const rows = async () => (await pageModel(t, '/admin/organization/guide', ada.headers, 'admin-guide')).view.rows.map((r) => [r.title, r.none ?? false]);
    expect(await rows()).not.toContainEqual(['Order finder', false]);
    await tell(t.ctx, ada.principal.orgId, { name: 'finder', title: 'Order finder', version: 2, tools: 'orders: person, mail: person' });
    await approveTemplate(t.ctx, ada.principal, 'finder', { version: 2, mark: 'copy-2' });
    const now = await pageModel(t, '/admin/organization/guide', ada.headers, 'admin-guide');
    expect(now.view.rows.find((r) => r.title === 'Order finder')?.says).toContain('Mail');
    expect((await t.app.request('/admin/organization/guide', { headers: bob.headers })).status).toBeGreaterThanOrEqual(400);
  });
});
