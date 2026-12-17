import { describe, expect, test } from 'bun:test';
import { BatchSchema, splitBatch, type Batch, type Wiki, type WikiPage } from '@vantage/connectors';
import { world } from '../testing.ts';
import { connectorFileKey } from '../api/push.ts';
import { checkPush } from '../render/push-task.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { readPage } from '../documents/pages.ts';
import { sourceById } from './repo.ts';
import { mirrorWiki, unsavedPages, wikiFacts } from './wiki-mirror.ts';
import { copyRead } from './mirror-once.ts';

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

  test("a page's document is owned by its maker and its version credited to its writer, never the mirror's owner, and a full read credits what was written before without a second version or item", async () => {
    const s = await payments();
    const bob = await s.bearer('bob');
    const email = (await s.ctx.db.query<{ email: string }>('select email from users where id = $1', [bob.principal.userId]))[0]!.email;
    const when = { created: '2026-03-01T09:00:00.000Z', updated: '2026-03-05T09:00:00.000Z' };
    const wiki = (people: Partial<WikiPage>): Wiki => ({ system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '1001' }, tree: TREE, pages: PAGES.map((p) => ({ ...p, ...when, ...people })) });
    await push(s, wiki({}));
    // Runs before this change credited the person who set the mirror up.
    const ada = (await s.ctx.db.query<{ started_by: string }>('select started_by from workspace_mirrors where workspace_id = $1', [s.made.workspaceId]))[0]!.started_by;
    await s.ctx.db.query('update versions set author_user_id = $2, credit_user_id = $2 where document_id in (select id from documents where workspace_id = $1)', [s.made.workspaceId, ada]);
    const count = async (): Promise<number[]> => [Number((await s.ctx.db.query<{ n: number }>('select count(*)::int as n from versions v join documents d on d.id = v.document_id where d.workspace_id = $1', [s.made.workspaceId]))[0]!.n), Number((await s.ctx.db.query<{ n: number }>('select count(*)::int as n from item_rows where workspace_id = $1', [s.made.workspaceId]))[0]!.n)];
    const before = await count();
    // The full read: the same versions, now naming a maker the hub knows by email and a writer it does not know at all.
    expect(await push(s, wiki({ author: { login: 'acct-bob', email, name: 'Bob Example' }, editor: { login: 'acct-cy', name: 'Cy Writer' } }))).toEqual([]);
    expect(await count()).toEqual(before);
    const doc = (await s.ctx.db.query<{ created_by: string; created_at: Date; credit: string; author: string; at: Date; name: string }>(
      "select d.created_by, d.created_at, v.credit_user_id as credit, v.author_user_id as author, v.created_at as at, u.display_name as name from documents d join versions v on v.id = d.head_version_id join users u on u.id = v.credit_user_id where d.workspace_id = $1 and d.name = 'Refund a charge'",
      [s.made.workspaceId],
    ))[0]!;
    expect(doc).toMatchObject({ created_by: bob.principal.userId, name: 'Cy Writer' });
    expect(doc.credit).toBe(doc.author);
    expect(doc.credit).not.toBe(ada);
    expect([doc.created_at.toISOString(), doc.at.toISOString()]).toEqual([when.created, when.updated]);
    // The template page's item asks as its maker, who owns it too, as its owner field names no one.
    const item = (await s.ctx.db.query<{ asker_id: string; owner_id: string }>("select asker_id, owner_id from item_rows where workspace_id = $1 and ref = '1005'", [s.made.workspaceId]))[0]!;
    expect(item).toEqual({ asker_id: bob.principal.userId, owner_id: bob.principal.userId });
    // A new Confluence version is a new version here, credited to its writer at its time.
    const next = wiki({ author: { login: 'acct-bob', email, name: 'Bob Example' }, editor: { login: 'acct-bob', email, name: 'Bob Example' } });
    next.pages = next.pages!.map((p) => (p.id === '1003' ? { ...p, version: 2, updated: '2026-03-06T09:00:00.000Z', body: `${p.body}\n\nOne more step.` } : p));
    await push(s, next);
    const head = (await s.ctx.db.query<{ credit: string; at: Date }>("select v.credit_user_id as credit, v.created_at as at from documents d join versions v on v.id = d.head_version_id where d.workspace_id = $1 and d.name = 'Refund a charge'", [s.made.workspaceId]))[0]!;
    expect([head.credit, head.at.toISOString()]).toEqual([bob.principal.userId, '2026-03-06T09:00:00.000Z']);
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

/** Title rules that share one labels anchor, as a real space's mapping writes them. */
const TITLE_MAPPING = `
items:
  - match: { title: "*CAB approval*" }
    labels: &cab
      App: { label: app }
      Project number: { label: project }
  - match: { title: "Change board: *" }
    labels: *cab
`;

describe('every page a real space holds saves (VAN-3202)', () => {
  test('pictures not shown in the text, pictures from outside, and links to missing headings never cost a page; a title rule makes an item', async () => {
    const s = await payments();
    await s.ctx.db.query("update workspace_mirrors set mapping = $1 where source_id = 'cm1'", [TITLE_MAPPING]);
    const w = (await s.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.made.workspaceId]))[0]!;
    await s.ctx.blob.put(connectorFileKey(w.org_id, 'cm1', sha('c')), PNG, 'image/png');
    // A picture as large as a document keeps one, so eleven pass a version's limit.
    const BIG = new Uint8Array(2_000_000);
    BIG.set(PNG);
    await s.ctx.blob.put(connectorFileKey(w.org_id, 'cm1', sha('d')), BIG, 'image/png');
    const pic = (id: string, name: string, hash: string, size = PNG.byteLength) => ({ id, name, url: `${SITE}/wiki/download/${id}`, size, contentType: 'image/png', sha256: sha(hash) });
    const big = Array.from({ length: 11 }, (_, i) => pic(`att6${i}`, `shot-${i}.png`, 'd', BIG.byteLength));
    const tree: NonNullable<Wiki['tree']> = [
      node('2001', 'Ops'),
      ...[
        ['2002', 'Drawing board'],
        ['2003', 'Icons'],
        ['2004', 'Anchors'],
        ['2005', 'Q3 CAB approval for Beacon'],
        ['2006', 'Masked pictures'],
        ['2007', 'Inline file'],
        ['2008', 'Screenshots'],
      ].map(([id, title]) => node(id!, title!, { parent: '2001' })),
    ];
    const pages: WikiPage[] = [
      page('2001', 'Ops', 'The ops pages.'),
      // A drawing macro's picture and a picture left attached are files of the page that its text never shows.
      page('2002', 'Drawing board', '![first](attachment:att10)\n\n_A Confluence kleki is not carried here._', { attachments: [pic('att10', 'image-20220316-202449.png', 'a'), pic('att11', '2022-04-04-0kx-kleki.png', 'c')] }),
      page('2003', 'Icons', 'Smile ![smile](/wiki/s/emoticons/smile.png) and ![dot](//cdn.example.com/dot.png) and ![raw](data:image/png;base64,AAAA) and ![up](../other/up.png).'),
      page('2004', 'Anchors', '## Steps\n\nBack to [the top](#) or [the end](#Anchors-TheEnd), or [the steps](#steps).'),
      page('2005', 'Q3 CAB approval for Beacon', '![board](attachment:att20)', { fields: { App: { type: 'text', value: 'Beacon' }, 'Project number': { type: 'text', value: 'PRJ-1042' } }, attachments: [pic('att20', 'board.png', 'a'), pic('att21', 'kleki.png', 'c')] }),
      // A value masked in a picture's words puts brackets in them; one picture is kept, the other is a file the page does not hold.
      page('2006', 'Masked pictures', '![API key rotation-2024 final.png](attachment:att40)\n\n![API key rotation-2023 final.png](attachment:att49)', { attachments: [pic('att40', 'login.png', 'a')] }),
      // A picture placed inside a line is a link to its file, which draws nothing.
      page('2007', 'Inline file', 'See [image-20240321-104656.png](attachment:att50) for the screen.', { attachments: [pic('att50', 'image-20240321-104656.png', 'c')] }),
      page('2008', 'Screenshots', big.map((b) => `![${b.name}](attachment:${b.id})`).join('\n\n'), { attachments: big }),
    ];
    const warnings = await push(s, { system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '2001' }, tree, pages });
    // A page whose files pass a version's limit saves its text and the files that fit, and says which it left out.
    expect(warnings).toEqual(['Screenshots: 2 files pass a version\'s limit of 20000000 bytes and stay links to Confluence: shot-9.png, shot-10.png']);
    const got = await docs(s);
    const by = (n: string): string => got.find((d) => d.name === n)!.id;
    const files = async (n: string): Promise<string[]> => (await headVersion(s.ctx.db, (await documentById(s.ctx.db, by(n)))!))!.attachments.map((a) => a.path).sort();
    // Every picture is kept and shown in the page, the ones its text never showed too.
    expect(await files('Drawing board')).toEqual(['assets/att10-image-20220316-202449.png', 'assets/att11-2022-04-04-0kx-kleki.png', 'pages/page.md']);
    expect(await text(s, by('Drawing board'))).toContain('![2022-04-04-0kx-kleki.png](assets/att11-2022-04-04-0kx-kleki.png)');
    // A picture by an address on the site is kept as one; one no address reaches reads as its words.
    const icons = await text(s, by('Icons'));
    expect(icons).toContain(`![smile](${SITE}/wiki/s/emoticons/smile.png)`);
    expect(icons).toContain('![dot](https://cdn.example.com/dot.png)');
    expect(icons).not.toContain('data:image');
    expect(icons).not.toContain('../other');
    // A link to a heading the page does not hold keeps its words; one to a heading it holds stays a link.
    const anchors = await text(s, by('Anchors'));
    expect(anchors).toContain('Back to the top or the end, or [the steps](#steps).');
    // The title rule made the page an item, with its labels, and no document.
    const item = (await s.ctx.db.query<{ title: string; labels: Record<string, unknown> }>("select title, labels from item_rows where workspace_id = $1 and ref = '2005'", [s.made.workspaceId]))[0];
    expect(item).toMatchObject({ title: 'Q3 CAB approval for Beacon', labels: { app: 'Beacon', project: 'PRJ-1042' } });
    expect(got.some((d) => d.name === 'Q3 CAB approval for Beacon')).toBe(false);
    // A picture whose words hold a masked secret draws from its file, and one the page does not hold links to Confluence.
    const masked = await text(s, by('Masked pictures'));
    expect(masked).toContain('![API key [masked secret] final.png](assets/att40-login.png)');
    expect(masked).toContain(`[API key [masked secret] final.png](${url('2006')})`);
    expect(masked).not.toContain('attachment:');
    // A kept picture the text only links to is also shown with the page's files.
    expect(await text(s, by('Inline file'))).toContain('- ![image-20240321-104656.png](assets/att50-image-20240321-104656.png)');
    const shots = await files('Screenshots');
    expect(shots).toHaveLength(10);
    expect(shots).not.toContain('assets/att69-shot-9.png');
    expect(await text(s, by('Screenshots'))).toContain(`[shot-9.png](${SITE}/wiki/download/att69)`);
  });
});

/** One rule for every release approval folder a space keeps, this year's and the next. */
const CAB_MAPPING = `
items:
  - match: { under: "*CAB and Release Management*" }
    labels:
      App: { label: app }
`;

describe('a pattern under a rule catches every folder that shares a phrase (VAN-3202)', () => {
  test('only leaf pages below any matching folder become items, once each, and a page kept before becomes its item', async () => {
    const s = await payments();
    const tree: NonNullable<Wiki['tree']> = [
      node('3001', 'Ops'),
      { id: '3002', kind: 'folder', title: 'Shop CAB and Release Management', parent: '3001', url: url('3002') },
      node('3003', '2026 - Shop CAB and Release Management', { parent: '3001' }),
      node('3004', 'Q1', { parent: '3003' }),
      node('3005', 'Beacon 2.4', { parent: '3004' }),
      node('3006', 'Beacon 2.3', { parent: '3002' }),
      node('3007', 'Kiosk - CAB and Release Management - v1 release', { parent: '3001' }),
      node('3008', 'Kiosk 1.0', { parent: '3007' }),
      node('3009', 'Notes', { parent: '3001' }),
    ];
    const pages = [
      ...tree.filter((n) => n.kind === 'page' && n.id !== '3009').map((n) => page(n.id, n.title, 'The approval.', { fields: { App: { type: 'text', value: n.title } } })),
      page('3009', 'Notes', 'See [the Beacon approval](wiki:3005).'),
    ];
    const wiki: Wiki = { system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '3001' }, tree, pages };
    const items = () => s.ctx.db.query<{ ref: string; key: string; labels: Record<string, unknown> }>('select ref, key, labels from item_rows where workspace_id = $1 order by ref', [s.made.workspaceId]);
    // Mirrored first with no rule, so every page is a page; then the rule comes, and the next full read meets it.
    await s.ctx.db.query("update workspace_mirrors set mapping = 'items: []' where source_id = 'cm1'");
    await push(s, wiki);
    expect((await docs(s)).map((d) => d.name)).toContain('Beacon 2.4');
    await s.ctx.db.query("update workspace_mirrors set mapping = $1 where source_id = 'cm1'", [CAB_MAPPING]);
    expect(await push(s, wiki)).toEqual([]);
    expect(await push(s, wiki)).toEqual([]);
    const got = await items();
    expect(got.map((i) => [i.ref, i.labels['app']])).toEqual([
      ['3005', 'Beacon 2.4'],
      ['3006', 'Beacon 2.3'],
      ['3008', 'Kiosk 1.0'],
    ]);
    // The pages with pages under them stay folders and pages, whatever their titles say.
    const names = (await docs(s)).map((d) => d.name);
    expect(names).toEqual(expect.arrayContaining(['2026 - Shop CAB and Release Management', 'Q1', 'Kiosk - CAB and Release Management - v1 release', 'Notes']));
    // The page kept before is its item now: its document is gone, and a link to it names the item.
    expect(names).not.toContain('Beacon 2.4');
    const notes = (await docs(s)).find((d) => d.name === 'Notes')!;
    expect(await text(s, notes.id)).toContain(`the Beacon approval (${got[0]!.key})`);
    // A leaf that pages come to sit under is a page again, and the run names the item it was.
    const grown = { ...wiki, tree: [...tree, node('3010', 'Rollback plan', { parent: '3005' })], pages: [] };
    expect(await push(s, grown)).toEqual([`Beacon 2.4: no rule makes it an item now, so it is a page again; its item ${got[0]!.key} stays until a person discards it`]);
    expect((await docs(s)).map((d) => d.name)).toContain('Beacon 2.4');
    expect(await items()).toHaveLength(3);
  });
});

describe('a page the mirror cannot save never holds the space (VAN-3202)', () => {
  test('pictures a page never shows, under text that swallows its Files list, stay links and the page saves', async () => {
    const s = await payments();
    const w = (await s.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.made.workspaceId]))[0]!;
    await s.ctx.blob.put(connectorFileKey(w.org_id, 'cm1', sha('c')), PNG, 'image/png');
    const pic = (id: string, name: string) => ({ id, name, url: `${SITE}/wiki/download/${id}`, size: PNG.byteLength, contentType: 'image/png', sha256: sha('c') });
    const tree: NonNullable<Wiki['tree']> = [node('5001', 'Ops'), node('5002', 'Deploy notes', { parent: '5001' })];
    // Two screenshots its text never shows, under a code block whose text held a fence, as a reader once wrote it: the last fence never closes.
    const notes = page('5002', 'Deploy notes', 'Run it:\n\n```\nmake ship\n```\nthen\n```', { attachments: [pic('att21659706', 'image-20220607-182747.png'), pic('att21659712', 'image-20220607-184332.png')] });
    const warnings = await push(s, { system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '5001' }, tree, pages: [page('5001', 'Ops', 'The ops pages.'), notes] });
    expect(warnings).toEqual(['Deploy notes: 2 pictures its text cannot show stay links to Confluence: image-20220607-182747.png, image-20220607-184332.png']);
    const doc = (await docs(s)).find((d) => d.name === 'Deploy notes')!;
    expect(await text(s, doc.id)).toContain(`${SITE}/wiki/download/att21659706`);
    expect((await headVersion(s.ctx.db, (await documentById(s.ctx.db, doc.id))!))!.attachments.map((a) => a.path)).toEqual(['pages/page.md']);
    expect(await unsavedPages(s.ctx.db, 'cm1')).toEqual([]);
  });

  test('a page that fails to save is owed and named on every run until it saves, and a full read is paid by the run that read the last page', async () => {
    const s = await payments();
    const tree: NonNullable<Wiki['tree']> = [node('6001', 'Ops'), node('6002', 'Broken', { parent: '6001' })];
    const wiki = (body: string): Wiki => ({ system: 'confluence', site: SITE, space: { key: 'PAY', name: 'Payments', home: '6001' }, tree, pages: [page('6001', 'Ops', 'The ops pages.'), page('6002', 'Broken', body)] });
    const first = await push(s, wiki('See [the board](view:no-such-view).'));
    expect(first).toHaveLength(1);
    expect(first[0]).toStartWith('Broken: not saved, and read again each run until it saves: ');
    expect(await unsavedPages(s.ctx.db, 'cm1')).toEqual(['6002']);
    // Read again and still failing, it is named again; the page beside it saved and owes nothing.
    expect(await push(s, wiki('See [the board](view:no-such-view).'))).toEqual(first);
    // The run that read the last page pays the full read, though a page is owed.
    await s.ctx.db.query("update workspace_mirrors set read_all = true where source_id = 'cm1'");
    await copyRead(s.ctx, 'default', 'cm1', new Date(), { observed: '2027-01-02T00:00:00.000Z', full: true });
    expect((await s.ctx.db.query<{ read_all: boolean }>("select read_all from workspace_mirrors where source_id = 'cm1'"))[0]!.read_all).toBe(false);
    // Read again, it saves, and nothing is owed.
    expect(await push(s, wiki('Fixed.'))).toEqual([]);
    expect(await unsavedPages(s.ctx.db, 'cm1')).toEqual([]);
  });
});
