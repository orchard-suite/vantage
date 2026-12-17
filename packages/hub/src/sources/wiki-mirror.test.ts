import { describe, expect, test } from 'bun:test';
import { BatchSchema, splitBatch, type Batch, type Wiki, type WikiPage } from '@vantage/connectors';
import { world } from '../testing.ts';
import { connectorFileKey } from '../api/push.ts';
import { checkPush } from '../render/push-task.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { readPage } from '../documents/pages.ts';
import { sourceById } from './repo.ts';
import { mirrorWiki, wikiFacts } from './wiki-mirror.ts';

const REL = `title: Rel
kind:
  name: Release approval
  base: work-item
  parts: [rel]
views: []
`;

const MAPPING = `
items:
  - match: { under: Release approvals }
    state: Approved
    states:
      rel: { APPROVED: done, PENDING: open }
    labels:
      App: { label: app }
      Project number: { label: project }
      Comments: { section: Comments }
`;

// A made-up value in a token's shape; never a live credential.
const TOKEN = `ATATT3xFfGF0${'Zq9Lm2Np4Rs6Tu8Vw'.repeat(2)}`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.4 a refund form');
const sha = (c: string): string => c.repeat(64);
const SITE = 'https://example.atlassian.net';
const url = (id: string): string => `${SITE}/wiki/spaces/PAY/pages/${id}`;

/** Ada's native space and a live mirror of Confluence space PAY under it, seeded once in a process. */
const payments = world(async (t) => {
  const ada = await t.bearer('ada');
  const make = async (name: string): Promise<string> => {
    const r = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) });
    expect(r.status).toBe(201);
    return String(r.body['slug']);
  };
  const native = await make('Payments');
  const mirror = await make('Payments wiki');
  expect((await t.json(`/api/v1/workspaces/${mirror}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: REL }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [mirror]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('cm1', $1, 'Confluence PAY', 'confluence-mirror', $2, 'wiki', 'cm-client', $3)", [w.org_id, w.id, JSON.stringify({ url: SITE, space: 'PAY', email: 'bot@example.com', token: 'https://vault.example.com/secrets/confluence' })]);
  await t.ctx.blob.put(connectorFileKey(w.org_id, 'cm1', sha('a')), PNG, 'image/png');
  await t.ctx.blob.put(connectorFileKey(w.org_id, 'cm1', sha('b')), PDF, 'application/pdf');
  const on = await t.json(`/api/v1/workspaces/${mirror}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'wiki', kind: 'rel', mapping: MAPPING, sister: native }) });
  expect(on.body).toMatchObject({ live: true });
  return { mirror, workspaceId: w.id };
});

const node = (id: string, title: string, over: Partial<NonNullable<Wiki['tree']>[number]> = {}) => ({ id, kind: 'page' as const, title, url: url(id), version: 1, ...over });
const TREE: NonNullable<Wiki['tree']> = [
  node('1001', 'Payments'),
  node('1002', 'Runbooks', { parent: '1001', place: 10 }),
  node('1003', 'Refund a charge', { parent: '1002', place: 0 }),
  node('1004', 'Rotate keys', { parent: '1002', place: 1 }),
  { id: '1006', kind: 'folder', title: 'Release approvals', parent: '1001', place: 20, url: url('1006') },
  node('1005', 'Release approval: Beacon 2.4', { parent: '1006' }),
  { id: '1007', kind: 'page', title: '', parent: '1001', url: url('1007'), restricted: true },
];

const page = (id: string, title: string, body: string, over: Partial<WikiPage> = {}): WikiPage => ({ id, title, url: url(id), version: 1, created: '2027-01-01T00:00:00.000Z', updated: '2027-01-02T00:00:00.000Z', body, fields: {}, keys: [], attachments: [], ...over });
const PAGES: WikiPage[] = [
  page('1001', 'Payments', 'Start with [Runbooks](wiki:1002) and [the Beacon approval](wiki:1005).'),
  page('1002', 'Runbooks', 'How we run payments.'),
  page('1003', 'Refund a charge', '![chart](attachment:att1)\n\nThen [rotate the keys](wiki:1004), and never read [the salaries](wiki:1007).', {
    attachments: [
      { id: 'att1', name: 'chart.png', url: `${SITE}/wiki/download/att1`, size: PNG.byteLength, contentType: 'image/png', sha256: sha('a') },
      { id: 'att2', name: 'Refund form.pdf', url: `${SITE}/wiki/download/att2`, size: PDF.byteLength, contentType: 'application/pdf', sha256: sha('b') },
    ],
  }),
  page('1004', 'Rotate keys', `The old token was token: ${TOKEN}`),
  page('1005', 'Release approval: Beacon 2.4', 'The approval.', { fields: { App: { type: 'text', value: 'Beacon' }, 'Project number': { type: 'text', value: 'PRJ-1042' }, Approved: { type: 'choice', values: ['APPROVED'] }, Comments: { type: 'text', value: 'Ship it.' } }, keys: ['PAY-7'] }),
];

/** Pushes a wiki as its connector would: masked by the push's guard, cut into slices, tree first, and each slice written. */
async function push(s: Awaited<ReturnType<typeof payments>>, wiki: Wiki): Promise<string[]> {
  const raw: Batch = { source: 'confluence-mirror', observed: '2027-01-02T00:00:00.000Z', partial: true, entities: [], relations: [], wiki };
  const out = checkPush({ text: JSON.stringify(raw), slug: 'wiki', receivedAt: '2027-01-02T00:00:00.000Z', who: 'x' });
  if (!out.ok) throw new Error(out.error);
  const source = (await sourceById(s.ctx.db, 'cm1'))!;
  const warnings: string[] = [];
  // A small slice size splits the pages from the tree, so the tree lands first as it does in a large space.
  for (const slice of splitBatch(BatchSchema.parse((JSON.parse(out.stored) as { batch: unknown }).batch), 600)) if (slice.wiki) warnings.push(...(await mirrorWiki(s.ctx, source, slice.wiki)).warnings);
  return warnings;
}

const docs = (s: Awaited<ReturnType<typeof payments>>) => s.ctx.db.query<{ id: string; name: string; slug: string; folder: string | null; place: number | null }>('select d.id, d.name, d.slug, f.name as folder, d.place from documents d left join folders f on f.id = d.folder_id where d.workspace_id = $1 and d.name <> $2 order by d.name', [s.made.workspaceId, 'Rel']);

async function text(s: Awaited<ReturnType<typeof payments>>, id: string): Promise<string> {
  const doc = (await documentById(s.ctx.db, id))!;
  return (await readPage(s.ctx, (await headVersion(s.ctx.db, doc))!, 'pages/page.md')) ?? '';
}

describe('a Confluence space mirrors into a space (VAN-3202)', () => {
  test('pages keep their tree and links, a template page becomes an item, a restricted page and a secret never land', async () => {
    const s = await payments();
    const wiki: Wiki = { system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '1001' }, tree: TREE, pages: PAGES };
    expect(await push(s, wiki)).toEqual([]);
    const got = await docs(s);
    expect(got.map((d) => [d.name, d.folder, d.place])).toEqual([
      ['Payments', null, 0],
      ['Refund a charge', 'Runbooks', 1],
      ['Rotate keys', 'Runbooks', 2],
      ['Runbooks', 'Runbooks', 0],
    ]);
    const folders = await s.ctx.db.query<{ name: string; place: number }>('select name, place from folders where workspace_id = $1 order by place', [s.made.workspaceId]);
    expect(folders).toEqual([
      { name: 'Runbooks', place: 1 },
      { name: 'Release approvals', place: 2 },
    ]);
    const by = (n: string): string => got.find((d) => d.name === n)!.id;
    const runbooks = got.find((d) => d.name === 'Runbooks')!.slug;
    const item = (await s.ctx.db.query<{ key: string; title: string; labels: Record<string, unknown>; state: string }>("select key, title, labels, state from item_rows where workspace_id = $1 and ref = '1005'", [s.made.workspaceId]))[0]!;
    expect(item).toMatchObject({ title: 'Release approval: Beacon 2.4', state: 'done', labels: { app: 'Beacon', project: 'PRJ-1042' } });
    const home = await text(s, by('Payments'));
    expect(home).toContain(`[Runbooks](view:${runbooks}>page)`);
    expect(home).toContain(`the Beacon approval (${item.key})`);
    const refund = await text(s, by('Refund a charge'));
    expect(refund).toMatch(/!\[chart\]\(assets\/att1-chart\.png\)/);
    expect(refund).toContain(`[the salaries](${SITE}/wiki/pages/viewpage.action?pageId=1007)`);
    expect(refund).toContain('- Refund form.pdf (kept with this page)');
    const files = (await headVersion(s.ctx.db, (await documentById(s.ctx.db, by('Refund a charge')))!))!.attachments.map((a) => a.path).sort();
    expect(files).toEqual(['artifacts/att2-refund-form.pdf', 'assets/att1-chart.png', 'pages/page.md']);
    // Nothing of a restricted page lands: no document, no title.
    expect(got.some((d) => d.name === '' || d.slug.includes('salar'))).toBe(false);
    expect((await s.ctx.db.query<{ title: string }>("select title from workspace_mirror_pages where page_id = '1007'"))[0]!.title).toBe('');
    // A secret is masked before it is stored, and the page is listed for its owner to rotate.
    expect(await text(s, by('Rotate keys'))).not.toContain(TOKEN);
    const facts = await wikiFacts(s.ctx.db, s.made.workspaceId);
    expect(facts).toMatchObject({ pages: 6, restricted: 1, masked: [{ title: 'Rotate keys', count: 1 }] });
  });

  test('a page renamed, moved, or restricted later keeps its document, and a restricted one loses its text', async () => {
    const s = await payments();
    const wiki: Wiki = { system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '1001' }, tree: TREE, pages: PAGES };
    await push(s, wiki);
    const before = await docs(s);
    const tree = TREE.map((n) => (n.id === '1003' ? { ...n, title: 'Refund a payment', parent: '1001', place: 5 } : n.id === '1004' ? { id: n.id, kind: n.kind, parent: n.parent!, url: n.url, title: '', restricted: true as const } : n));
    expect(await push(s, { ...wiki, tree, pages: [] })).toEqual([]);
    const after = await docs(s);
    expect(after.map((d) => d.id).sort()).toEqual(before.map((d) => d.id).sort());
    const refund = after.find((d) => d.id === before.find((b) => b.name === 'Refund a charge')!.id)!;
    expect([refund.name, refund.folder, refund.place]).toEqual(['Refund a payment', null, 1]);
    // The files the page kept stay with it through the rename.
    expect(await text(s, refund.id)).toContain('assets/att1-chart.png');
    const rotate = await text(s, before.find((b) => b.name === 'Rotate keys')!.id);
    expect(rotate).toContain('restricted in [Confluence]');
    expect(rotate).not.toContain('The old token');
  });
});
