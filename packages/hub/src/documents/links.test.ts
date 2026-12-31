import { describe, expect, test } from 'bun:test';
import { world, withReader, headVersionOf } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { carriedBundle, storedBundle } from './derived.ts';
import { documentById, headVersion } from './repo.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';

const MAP = (name = 'Catalog', withSeam = true) => `title: Map
nodes:
  - { id: users, name: Users }
  - { id: catalog, name: ${name}, description: Every service and who owns it. }
relations:
  - { from: users, to: catalog, label: reads }
views:
  - id: whole
    title: The Whole Map
${withSeam ? `  - id: seam
    title: The Seam
    include: { nodes: [users, catalog] }
` : ''}`;

const GUIDE = `title: Guide
views:
  - id: guide
    kind: doc
    title: The Guide
    file: pages/guide.md
`;

const DECK = `title: Talk
views:
  - id: talk
    kind: deck
    title: The Talk
    file: pages/talk.md
`;

/** A Team space holding the Map, seeded once. */
const team = world(async (t) => {
  const me = await t.bearer('reader', { admin: true });
  const ws = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) });
  const slug = String(ws.body['slug']);
  expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: MAP() }) })).status).toBe(201);
  return { me, slug };
});

async function setup() {
  const t = await team();
  const { me, slug } = t.made;
  const create = (body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
  return { t, me, slug, create, worker: createWorker(t.ctx) };
}

const PAGE = '# Guide\n\nThe [[map>catalog]] answers what runs. See [the seam](view:map>seam/catalog).\n\n![The seam](view:map>seam)\n';

describe('references across a space (VAN-3040)', () => {
  test('a page is read beside a picture of another document, and the save checks the picture is there (VAN-3110)', async () => {
    const { t, me, slug, create, worker } = await setup();
    const story = (beside: string) => `title: Story\nviews:\n  - { id: story, kind: doc, title: The Story, beside: "${beside}", file: pages/story.md }\n`;
    const gone = await create({ yaml: story('map>nope'), pages: { 'pages/story.md': 'The [[map>catalog]].' } });
    expect(gone.status).toBe(422);
    expect(String(gone.body['error'])).toContain('view map>nope');
    expect((await create({ yaml: story('map>seam'), pages: { 'pages/story.md': 'The [[map>catalog]].' } })).status).toBe(201);
    await worker.drain();
    const links = await t.ctx.db.query<{ kind: string; ref: string }>("select l.rel as kind, l.target_ref as ref from links l join documents d on d.id = l.source_id where d.slug = 'story' order by l.rel");
    expect(links).toEqual([{ kind: 'beside', ref: 'seam' }, { kind: 'box', ref: 'catalog' }]);
    // The diagram's readers hear of the page as the picture's Story.
    const res = await t.app.request(`/w/${slug}/map/api/bundle`, { headers: me.headers });
    const map = withReader(res, (await res.json()) as Record<string, unknown>) as unknown as { hub: { stories?: unknown } };
    expect(map.hub.stories).toEqual([{ view: 'seam', document: 'story', page: 'story', title: 'Story' }]);
    // A copy that stands alone carries both sides: the page's holds the picture, the diagram's holds the page.
    const copy = async (doc: string): Promise<{ views: { id: string; beside?: string; asDocument?: string }[]; lent?: { document: string; views: { id: string; away: unknown }[] }[] }> => {
      const d = (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [doc]))[0]!;
      const head = (await headVersion(t.ctx.db, (await documentById(t.ctx.db, d.id))!))!;
      return JSON.parse(await carriedBundle(t.ctx, head, (await storedBundle(t.ctx, head))!.bundle));
    };
    const page = await copy('story');
    expect(page.lent?.map((l) => [l.document, l.views.map((v) => [v.id, v.away])])).toEqual([['map', [['map>seam', { document: 'map', view: 'seam', here: true }]]]]);
    const diagram = await copy('map');
    expect(diagram.views.filter((v) => v.asDocument !== undefined).map((v) => [v.id, v.beside, v.asDocument])).toEqual([['story>story', 'seam', 'map']]);
    // Taking the walked picture away names the page that reads beside it.
    const cut = await t.json(`/api/v1/workspaces/${slug}/documents/map`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ yaml: MAP('Catalog', false), expectedVersion: await headVersionOf(t, slug, 'map') }) });
    expect(cut.body['brokenLinks']).toEqual([{ document: `${slug}/story`, view: 'story', kind: 'beside', ref: 'seam' }]);
  });

  test('a save refuses a reference to what another document does not hold, from a page or a deck, or to a document of another space; a view a live source draws is held', async () => {
    const { t, me, create } = await setup();
    const gone = await create({ yaml: GUIDE, pages: { 'pages/guide.md': 'The [[map>nope]] and [x](view:map>missing).' } });
    expect(gone.status).toBe(422);
    expect(String(gone.body['error'])).toContain('box map>nope');
    expect(String(gone.body['error'])).toContain('view map>missing');
    const nowhere = await create({ yaml: GUIDE, pages: { 'pages/guide.md': 'The [[ghost>catalog]].' } });
    expect(nowhere.status).toBe(422);
    expect(String(nowhere.body['error'])).toContain('document ghost');
    const bad = await create({ yaml: DECK, pages: { 'pages/talk.md': '## Cover\n\nThe [[map>nope]].\n' } });
    expect(bad.status).toBe(422);
    expect(String(bad.body['error'])).toContain('box map>nope');
    // A document of another space is out of reach.
    const other = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Elsewhere' }) });
    const there = await t.json(`/api/v1/workspaces/${String(other.body['slug'])}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: MAP().replace('title: Map', 'title: Far') }) });
    expect(there.status).toBe(201);
    const reach = await create({ yaml: GUIDE, pages: { 'pages/guide.md': 'The [[far>catalog]].' } });
    expect(reach.status).toBe(422);
    expect(String(reach.body['error'])).toContain('document far');
    // A view another document's live source draws is held, whatever the source holds now.
    const lab = 'title: Lab\nnodes:\n  - id: lab\n    name: Lab\n    observe: { source: lab, types: [host], view: {} }\n';
    expect((await create({ yaml: lab, name: 'Lab', slug: 'lab' })).status).toBe(201);
    expect((await create({ yaml: GUIDE, pages: { 'pages/guide.md': 'Where each host runs: [placement](view:lab>lab-placement).' } })).status).toBe(201);
  });

  test('a save that takes away what a page elsewhere names saves, warns, and queues that page to draw again', async () => {
    const { t, me, slug, create } = await setup();
    const guide = await create({ yaml: GUIDE, pages: { 'pages/guide.md': PAGE } });
    expect(guide.status).toBe(201);
    const save = async (yaml: string) => t.json(`/api/v1/workspaces/${slug}/documents/map`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, slug, 'map') }) });
    // A rename reaches the page at its next draw.
    expect((await save(MAP('Service Catalog'))).status).toBe(200);
    const queued = await t.ctx.db.query<{ document_id: string }>("select payload->>'documentId' as document_id from jobs where state = 'queued'");
    expect(queued.map((j) => j.document_id)).toContain(String((guide.body['document'] as { id: string }).id));
    // Taking the view away saves, and names the page that pointed at it.
    const broke = await save(MAP('Service Catalog', false));
    expect(broke.status).toBe(200);
    expect(broke.body['brokenLinks']).toEqual([
      { document: `${slug}/guide`, view: 'guide', kind: 'figure', ref: 'seam' },
      { document: `${slug}/guide`, view: 'guide', kind: 'link', ref: 'seam/catalog' },
    ]);
    // Each document's outline says what it links to and what links to it.
    const map = await outline(t.ctx, me.principal, parseAddress(`${slug}/map`));
    expect(map).toContain('linked from: 1 thing');
    expect(map).toContain(`  ${slug}/guide (Guide): view guide box, view guide figure, view guide link`);
    expect(await outline(t.ctx, me.principal, parseAddress(`${slug}/guide`))).toContain(`links to: ${slug}/map (3)`);
  });
});

describe('a diagram\'s docs contract counts the pages of other documents (VAN-3110)', () => {
  const HELD = `${MAP()}docs:\n  kind: system\n  pages: ["story>story"]\n  checks: [name-every-box]\n`;
  const story = 'title: Story\nviews:\n  - { id: story, kind: doc, title: The Story, beside: "map>seam", file: pages/story.md }\n';
  const BOTH = 'The [[map>users]] read the [[map>catalog]].';

  test('the contract is met by a page elsewhere, and a save of that page that would break it saves nothing', async () => {
    const { t, me, slug, create } = await setup();
    const put = async (doc: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${slug}/documents/${doc}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ ...body, expectedVersion: await headVersionOf(t, slug, doc) }) });
    // With no page yet the contract cannot be met: the page it asks for is nowhere, and no page names a box.
    const early = await put('map', { yaml: HELD });
    expect(early.status).toBe(422);
    expect(String(early.body['error'])).toContain('docs-page-missing');
    expect((await create({ yaml: story, pages: { 'pages/story.md': BOTH } })).status).toBe(201);
    expect((await put('map', { yaml: HELD })).status).toBe(200);
    // The page drops the only mention of a box: the diagram's contract would fail, so the page does not save.
    const drop = await put('story', { yaml: story, pages: { 'pages/story.md': 'Only the [[map>catalog]].' } });
    expect(drop.status).toBe(422);
    expect(String(drop.body['error'])).toContain('docs contract');
    expect(String(drop.body['error'])).toContain('users');
    // A change that leaves the contract whole saves.
    expect((await put('story', { yaml: story, pages: { 'pages/story.md': `${BOTH} And again.` } })).status).toBe(200);
  });
  test('the contract finds a page that never names the diagram, and a section that only points at another page passes', async () => {
    const { t, me, slug, create } = await setup();
    const put = async (doc: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${slug}/documents/${doc}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ ...body, expectedVersion: await headVersionOf(t, slug, doc) }) });
    const more = `${BOTH}\n\n## Reading on {#more}\n\n[The guide](view:guide>guide) says how the team keeps the map true, who changes it, when a change is reviewed, and what a reader does when a box is wrong or out of date.\n`;
    expect((await create({ yaml: GUIDE, pages: { 'pages/guide.md': '# Guide\n\nShort.\n' } })).status).toBe(201);
    expect((await create({ yaml: story, pages: { 'pages/story.md': more } })).status).toBe(201);
    const asked = `${MAP()}docs:\n  kind: system\n  pages: ["story>story", "guide>guide"]\n  checks: [name-every-box, sections-name-boxes]\n`;
    const saved = await put('map', { yaml: asked });
    expect(String(saved.body['error'] ?? '')).toBe('');
    expect(saved.status).toBe(200);
  });
});
