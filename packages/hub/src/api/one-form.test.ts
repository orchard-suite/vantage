import { describe, expect, test } from 'bun:test';
import { testApp, withReader } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

type Ws = { slug: string };
type Move = { document: string; folder?: string; pieces: { view: string; form: string; slug: string }[]; repointed: string[]; error?: string };

const SHOP = `title: Shop
nodes:
  - { id: web, name: Web, type: web }
  - { id: api, name: API, type: api }
relations:
  - { from: web, to: api, label: calls }
views:
  - id: requests
    title: Requests
  - id: how
    kind: doc
    title: How an Order Works
    beside: requests
    file: pages/how.md
  - id: talk
    kind: deck
    title: Order Talk
    file: pages/talk.md
docs:
  kind: system
  pages: [how]
evidence:
  - { to: how#arrive, files: [src/web.ts], commit: abc1234 }
`;
const HOW = '# How an order works\n\n## Arrive {#arrive}\n\nThe [[web]] calls the [[api]]. See [the talk](view:talk).\n';
const TALK = '## Orders\n\nThe [[api]] takes them.\n\n## The path\n\n![](view:requests)\n\nRead [how it arrives](view:how#arrive).\n';
const NOTES = 'title: Notes\nviews:\n  - id: notes\n    kind: doc\n    title: Notes\n    text: "Read [how](view:shop>how#arrive) first."\n';

describe('one form per document, for the documents a hub already holds (VAN-3110)', () => {
  test('a dry run lists the move, and the move takes each page and deck to a document of its own', async () => {
    const t = await testApp();
    const me = await t.bearer('admin', { admin: true });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as Ws[])[0]!.slug;
    const post = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    const made = await post(`/api/v1/workspaces/${ws}/documents`, { yaml: SHOP, name: 'Shop', pages: { 'pages/how.md': HOW, 'pages/talk.md': TALK } });
    expect(made.status).toBe(201);
    expect((await post(`/api/v1/workspaces/${ws}/documents`, { yaml: NOTES, name: 'Notes' })).status).toBe(201);
    const shop = (made.body['document'] as { id: string }).id;
    const comment = await post(`/api/v1/workspaces/${ws}/documents/shop/comments`, { text: 'Is this still true?', view: 'how' });
    expect(comment.status).toBe(201);

    const other = await t.bearer('reader');
    expect((await t.json('/api/v1/admin/one-form', { method: 'POST', headers: other.headers, body: '{}' })).status).toBe(403);

    const dry = await post('/api/v1/admin/one-form', {});
    expect(dry.status).toBe(200);
    expect(dry.body['dryRun']).toBe(true);
    const planned = dry.body['moves'] as Move[];
    expect(planned.map((m) => [m.document, m.pieces.map((p) => `${p.view}:${p.form}:${p.slug}`)])).toEqual([['shop', ['how:pages:how-an-order-works', 'talk:deck:order-talk']]]);
    expect(((await t.json(`/api/v1/workspaces/${ws}/documents`, { headers: me.headers })).body['documents'] as unknown[]).length).toBe(2);
    // The workspace holds another document, so the diagram and its pages take a folder of the diagram's name.
    expect(planned[0]!.folder).toBe('Shop');

    const done = await post('/api/v1/admin/one-form', { dryRun: false, workspace: ws });
    const moved = (done.body['moves'] as Move[])[0]!;
    expect(moved.error).toBeUndefined();
    expect(moved.repointed).toEqual(['notes']);

    const text = async (doc: string, path = '') => (await t.app.request(`/api/v1/workspaces/${ws}/documents/${doc}${path}`, { headers: me.headers })).text();
    const yaml = async (doc: string) => {
      const head = (await t.json(`/api/v1/workspaces/${ws}/documents/${doc}`, { headers: me.headers })).body['headVersion'] as { id: string };
      return text(doc, `/versions/${head.id}?format=yaml`);
    };
    const diagram = await yaml('shop');
    expect(diagram).not.toContain('kind: doc');
    expect(diagram).not.toContain('kind: deck');
    expect(diagram).toContain('how-an-order-works>how');
    expect(diagram).not.toContain('how#arrive');
    const page = await yaml('how-an-order-works');
    expect(page).toContain('beside: shop>requests');
    expect(page).toContain('how#arrive');
    expect(await yaml('notes')).toContain('view:how-an-order-works>how#arrive');

    // An old link to the page opens the document that holds it now, and its comment went with it.
    const old = await t.app.request(`/w/${ws}/shop?view=how`, { headers: me.headers, redirect: 'manual' });
    expect(old.headers.get('location') ?? '').toContain('how-an-order-works');
    const served = await t.app.request(`/api/bundle?file=${ws}/shop`, { headers: me.headers });
    expect((withReader(served, (await served.json()) as Record<string, unknown>)['hub'] as { moved: unknown }).moved).toEqual({ how: `/w/${ws}/how-an-order-works`, talk: `/w/${ws}/order-talk` });
    const rows = await t.ctx.db.query<{ slug: string }>('select d.slug from comments c join documents d on d.id = c.document_id where c.view_id = $1', ['how']);
    expect(rows.map((r) => r.slug)).toEqual(['how-an-order-works']);
    expect(await t.ctx.db.query('select 1 from comments where document_id = $1', [shop])).toEqual([]);

    // The page names the deck, which was saved after it, and the link is indexed all the same.
    const links = await t.ctx.db.query<{ a: string; b: string }>("select d.slug as a, o.slug as b from document_links l join documents d on d.id = l.document_id join documents o on o.id = l.target_document_id where l.kind = 'link' order by 1, 2");
    expect(links.map((l) => `${l.a}>${l.b}`)).toEqual(expect.arrayContaining(['how-an-order-works>order-talk']));

    const filed = await t.ctx.db.query<{ slug: string; folder: string | null }>('select d.slug, f.name as folder from documents d left join folders f on f.id = d.folder_id order by d.slug');
    expect(filed).toEqual([{ slug: 'how-an-order-works', folder: 'Shop' }, { slug: 'notes', folder: null }, { slug: 'order-talk', folder: 'Shop' }, { slug: 'shop', folder: 'Shop' }]);

    // Nothing mixes forms now, so a second run moves nothing.
    expect((await post('/api/v1/admin/one-form', { dryRun: false })).body['moves']).toEqual([]);
  });
  test('a document of many pages gives each a document of its own and becomes a folder, and the journal still reaches a page by its path', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const a = await agent(t, me.headers);
    // The old shape: one pages document that holds every page of a folder of the contract.
    const pages = `title: Projects\nviews:\n  - { id: alpha, kind: doc, title: Alpha, group: Active, file: pages/alpha.md }\n  - { id: beta, kind: doc, title: Beta, group: Active / Later, file: pages/beta.md }\n  - { id: notes, kind: doc, title: Notes, file: pages/deep/notes.md }\n`;
    const made = await a.call('vantage_write', { writes: [{ address: '~/projects', text: pages }, { address: '~/projects/pages/alpha.md', text: '# Alpha\n\nSee [beta](view:beta).\n' }, { address: '~/projects/pages/beta.md', text: '# Beta\n' }, { address: '~/projects/pages/deep/notes.md', text: '# Notes\n' }] });
    expect(made).toContain('/projects');
    const before = await a.call('read_page', { path: 'projects/alpha.md' });
    expect(before).toContain('# Alpha');

    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as (Ws & { kind: string })[]).find((w) => w.kind === 'personal')!.slug;
    const post = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    const dry = ((await post('/api/v1/admin/one-form', { workspace: ws })).body['moves'] as (Move & { whole?: boolean })[])[0]!;
    expect([dry.document, dry.whole, dry.folder, dry.pieces.map((p) => p.slug)]).toEqual(['projects', true, 'Projects', ['alpha', 'beta', 'notes']]);
    const moved = ((await post('/api/v1/admin/one-form', { dryRun: false, workspace: ws })).body['moves'] as Move[])[0]!;
    expect(moved.error).toBeUndefined();

    // The document is gone; a folder of its name holds its pages, with a folder inside for each group.
    const filed = await t.ctx.db.query<{ slug: string; folder: string | null; parent: string | null }>('select d.slug, f.name as folder, pf.name as parent from documents d left join folders f on f.id = d.folder_id left join folders pf on pf.id = f.parent_id order by d.slug');
    expect(filed).toEqual([{ slug: 'alpha', folder: 'Active', parent: 'Projects' }, { slug: 'beta', folder: 'Later', parent: 'Active' }, { slug: 'notes', folder: 'Projects', parent: null }]);
    expect(await a.call('vantage_read', { addresses: ['~/alpha/pages/alpha.md'] })).toContain('(view:beta>beta)');

    // Every old address of a page opens the page: by ?view=, after #, and the document's own opens the folder.
    const old = await t.app.request(`/w/${ws}/projects?view=alpha`, { headers: me.headers, redirect: 'manual' });
    expect(old.headers.get('location')).toBe(`/w/${ws}/alpha?view=alpha`);
    const bare = await (await t.app.request(`/w/${ws}/projects`, { headers: me.headers })).text();
    expect(bare).toContain(`"beta":"/w/${ws}/beta"`);
    expect(bare).toContain('tab=documents&amp;folder=');

    // The journal reaches each page by the path it always had, and a write lands on the moved page, never a second one.
    expect(await a.call('read_page', { path: 'projects/alpha.md' })).toContain('See [beta](view:beta>beta).');
    expect(await a.call('read_page', { path: 'projects/deep/notes.md' })).toContain('# Notes');
    const rev = /Revision ([0-9a-f]{12})/.exec(await a.call('read_page', { path: 'projects/beta.md' }))![1]!;
    expect(await a.call('write_page', { path: 'projects/beta.md', revision: rev, page: '# Beta\n\nMore.\n' })).toContain('projects/beta.md');
    expect(await a.call('vantage_read', { addresses: ['~/beta/pages/beta.md'] })).toContain('More.');
    const listed = await a.call('list_pages', { dir: 'projects' });
    for (const path of ['projects/alpha.md', 'projects/beta.md', 'projects/deep/notes.md']) expect(listed).toContain(path);
    // A new page under the same folder is its own document there.
    const empty = /Revision ([0-9a-f]{12})/.exec(await a.call('read_page', { path: 'projects/gamma.md' }))![1]!;
    await a.call('write_page', { path: 'projects/gamma.md', revision: empty, page: '# Gamma\n' });
    expect((await t.ctx.db.query<{ slug: string; folder: string }>("select d.slug, f.name as folder from documents d join folders f on f.id = d.folder_id where d.slug = 'gamma'"))).toEqual([{ slug: 'gamma', folder: 'Projects' }]);
    expect((await t.ctx.db.query('select 1 from documents')).length).toBe(4);
    await t.ctx.db.close();
  });

  test('two documents of many pages that link each other move in one run, each read as it stands when its turn comes', async () => {
    const t = await testApp();
    const me = await t.bearer('admin', { admin: true });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as Ws[])[0]!.slug;
    const post = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    const many = (title: string, ids: string[]) => `title: ${title}\nviews:\n${ids.map((id) => `  - { id: ${id}, kind: doc, title: ${id}, file: pages/${id}.md }\n`).join('')}`;
    expect((await post(`/api/v1/workspaces/${ws}/documents`, { yaml: many('Atlas Spec', ['atlas-data', 'atlas-rules']), name: 'Atlas Spec', slug: 'atlas-spec', pages: { 'pages/atlas-data.md': '# Data\n', 'pages/atlas-rules.md': '# Rules\n' } })).status).toBe(201);
    // The later document links the earlier one's pages, so the earlier move rewrites it before its own turn.
    const linked = '# Overview\n\nRead [the data](view:atlas-spec>atlas-data) and [the rules](view:atlas-spec>atlas-rules).\n';
    expect((await post(`/api/v1/workspaces/${ws}/documents`, { yaml: many('Platform Spec', ['platform-overview', 'platform-flows']), name: 'Platform Spec', slug: 'platform-spec', pages: { 'pages/platform-overview.md': linked, 'pages/platform-flows.md': '# Flows\n' } })).status).toBe(201);
    const moves = (await post('/api/v1/admin/one-form', { dryRun: false, workspace: ws })).body['moves'] as Move[];
    expect(moves.map((m) => [m.document, m.error])).toEqual([['atlas-spec', undefined], ['platform-spec', undefined]]);
    const page = await (await agent(t, me.headers)).call('vantage_read', { addresses: [`${ws}/platform-overview/pages/platform-overview.md`] });
    expect(page).toContain('(view:atlas-data>atlas-data)');
    expect((await post('/api/v1/admin/one-form', { workspace: ws })).body['moves']).toEqual([]);
    await t.ctx.db.close();
  });
});
