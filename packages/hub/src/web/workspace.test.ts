import { describe, expect, test } from 'bun:test';
import { testApp, SAMPLE_YAML } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  return { t, me, ws };
}

describe('workspace page', () => {
  test('shows its documents a section per form: diagrams, pages, decks (VAN-3041)', async () => {
    const { t, me, ws } = await seeded();
    const create = (body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    expect((await create({ yaml: 'title: Talk\nviews:\n  - { id: talk, kind: deck, title: Talk, file: pages/talk.md }\n', pages: { 'pages/talk.md': '## Cover\n\nHello.\n' } })).status).toBe(201);
    expect((await create({ yaml: 'title: Notes\nviews:\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n', pages: { 'pages/notes.md': '# Notes\n\nHello.\n' } })).status).toBe(201);
    await createWorker(t.ctx).drain();
    const html = await (await t.app.request(`/w/${ws.slug}?tab=documents`, { headers: me.headers })).text();
    const at = (heading: string): number => html.indexOf(`${heading} <span class="tally">1</span>`);
    expect(at('Diagrams')).toBeGreaterThan(0);
    expect(at('Pages')).toBeGreaterThan(at('Diagrams'));
    expect(at('Decks')).toBeGreaterThan(at('Pages'));
    expect(html).toMatch(/tab=documents" aria-current="page">.*?<span class="t">Docs<\/span><span class="ct">3<\/span>/);
    // Each card says what it holds in its form's word, and shows it: a page's opening, a deck's first slide.
    expect(html).toContain('1 page');
    expect(html).toContain('1 slide');
    const thumb = async (doc: string): Promise<string> => (await t.app.request(`/w/${ws.slug}/${doc}/thumb.svg`, { headers: me.headers })).text();
    expect(await thumb('notes')).toContain('>Notes</text>');
    expect(await thumb('talk')).toContain('Hello.');
    expect(await thumb('talk')).toContain('viewBox="0 0 1920 1080"');
    // A save keeps each form; one saved before forms were kept gets its form when it is next drawn.
    const forms = async (): Promise<string[]> => (await t.ctx.db.query<{ form: string | null }>('select form from documents order by slug')).map((r) => r.form ?? 'none');
    expect(await forms()).toEqual(['pages', 'diagram', 'deck']);
    await t.ctx.db.query("update documents set form = null, parts = null where slug = 'talk'");
    await t.ctx.db.query("insert into jobs (id, org_id, kind, payload) select 'redraw', org_id, 'overlay', jsonb_build_object('documentId', id, 'head', true) from documents where slug = 'talk'");
    await createWorker(t.ctx).drain();
    expect(await forms()).toEqual(['pages', 'diagram', 'deck']);
    expect((await t.ctx.db.query<{ parts: number }>("select parts from documents where slug = 'talk'"))[0]!.parts).toBe(1);
  });


  test('lists its documents under the frame, with the workspace marked in the sidebar', async () => {
    const { t, me, ws } = await seeded();
    const res = await t.app.request(`/w/${ws.slug}`, { headers: me.headers });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`href="/w/${ws.slug}" aria-current="page"`);
    expect(html).toContain(`href="/w/${ws.slug}/sample"`);
    const documents = await (await t.app.request(`/w/${ws.slug}?tab=documents`, { headers: me.headers })).text();
    expect(documents).toContain('Diagrams <span class="tally">1</span>');
    expect(documents).toContain(`/api/v1/workspaces/${ws.slug}/export`);
    // An author's own space says nothing of access; a reader's would say they can only view.
    expect(html).not.toContain('You can view');
    expect((await t.app.request(`/w/${ws.slug}`)).status).toBe(401);
    expect((await t.app.request('/w/nope', { headers: me.headers })).status).toBe(404);
  });

  test('the Documents part keeps its own address on folder, sort, and layout links', async () => {
    const { t, me, ws } = await seeded();
    const made = await t.json(`/api/v1/workspaces/${ws.slug}/folders`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Networks' }) });
    const id = made.body['id'] as string;
    const html = await (await t.app.request(`/w/${ws.slug}?tab=documents`, { headers: me.headers })).text();
    expect(html).toContain(`href="/w/${ws.slug}?tab=documents&amp;folder=${id}"`.replace('&amp;', '&'));
    expect(html).toContain(`href="/w/${ws.slug}?tab=documents&amp;sort=name"`);
    expect(html).not.toContain('?tab=documents?');
  });

  test('connectors, publications, members and activity tabs', async () => {
    const { t, me, ws } = await seeded();
    const none = await (await t.app.request(`/w/${ws.slug}?tab=connectors`, { headers: me.headers })).text();
    expect(none).toContain('No connectors in this workspace yet.');
    await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Azure', connector: 'push', clientId: 'app-azure' }) });
    const src = await (await t.app.request(`/w/${ws.slug}?tab=connectors`, { headers: me.headers })).text();
    expect(src).toContain('Signs in as the app <code>app-azure</code>');
    expect(src).not.toContain('data-run="/api/v1/sources');

    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    const docId = (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [wsId]))[0]!.id;
    await t.ctx.db.query(`insert into publications (id, org_id, workspace_id, document_id, name, formats, target, config, trigger) values ('p1', $1, $2, $3, 'Wiki page', '["png","pdf"]', 'fs', '{"path":"/tmp/x"}', '{"kind":"on-save"}')`, [DEFAULT_ORG, wsId, docId]);
    const pubs = await (await t.app.request(`/w/${ws.slug}?tab=publications`, { headers: me.headers })).text();
    expect(pubs).toContain('Wiki page');
    expect(pubs).toContain('Sample as PNG, PDF to fs');
    expect(pubs).toContain('On every new version');
    expect(pubs).toContain(`data-run="/api/v1/workspaces/${ws.slug}/publications/p1/run"`);
    const run = await t.app.request(`/api/v1/workspaces/${ws.slug}/publications/p1/run`, { method: 'POST', headers: me.headers });
    expect(run.status).toBe(202);

    const members = await (await t.app.request(`/w/${ws.slug}?tab=members`, { headers: me.headers })).text();
    expect(members).toContain('Can edit');
    expect(members).toContain('/grants');

    const act = await (await t.app.request(`/w/${ws.slug}?tab=activity`, { headers: me.headers })).text();
    expect(act).toContain('saved a new version of');
    expect(act).toContain('<b>Sample</b>');
    expect(act).toContain('asked to publish');
  });

  test('a viewer sees no members tab and no run buttons', async () => {
    const { t, ws } = await seeded();
    const viewer = await t.bearer('viewer');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g1', $1, $2, 'viewer', 'user', $3)", [DEFAULT_ORG, wsId, viewer.principal.userId]);
    const html = await (await t.app.request(`/w/${ws.slug}?tab=members`, { headers: viewer.headers })).text();
    expect(html).not.toContain('?tab=members"');
    expect(html).toContain('You can view');
    const pubs = await (await t.app.request(`/w/${ws.slug}?tab=publications`, { headers: viewer.headers })).text();
    expect(pubs).not.toContain('data-run=');
  });
});
