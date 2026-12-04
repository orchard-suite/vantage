import { describe, expect, test } from 'bun:test';
import { testApp, withReader } from '../testing.ts';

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
});
