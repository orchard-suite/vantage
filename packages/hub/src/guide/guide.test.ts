/** A program's guide (VAN-5098): when a page may be out of date, who may say otherwise, and what the draft job is handed. */
import { describe, expect, test } from 'bun:test';
import { accessibleWorkspaces } from '../authz.ts';
import { DOMAIN_KIND, FEATURE_KIND } from '../catalog/features.ts';
import { jobsWorld } from '../jobs/fixture.ts';
import { check, GUIDE_JOB } from '../jobs/fire.ts';
import { tell } from '../templates/fixture.ts';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { guideBook } from './book.ts';
import { judge, type CoverageInput } from './coverage.ts';
import { spaceGuide } from './of.ts';
import { markPage, seePages, type CoveredFeature, type SeenPage } from './seen.ts';

const YAML = `title: Shop guide
guide:
  parts:
    - { name: Start, chapters: [take-an-order] }
  shelf:
    - { name: Orders, pages: [orders, refunds, old-notes] }
views:
  - { id: take-an-order, title: Take an order, kind: doc, file: pages/take.md, line: Take one and find it again., chapter: { before: Nothing., after: Take an order., uses: [orders] } }
  - { id: orders, title: Order list, kind: doc, file: pages/orders.md, line: Every order., features: [orders] }
  - { id: refunds, title: Refunds, kind: doc, file: pages/refunds.md, line: Give money back., features: [refunds] }
  - { id: old-notes, title: Old notes, kind: doc, file: pages/old.md, line: What a clerk wrote., features: [old-notes] }
`;
const FILES = {
  'pages/take.md': '## Find it again\n\nThe [Order list](view:orders) holds it.\n',
  'pages/orders.md': '## What each part does\n\nNewest first.\n',
  'pages/refunds.md': '![Give money back](films/refund.mp4)\n\n## What it does\n\nIt pays the shopper.\n',
  'pages/old.md': '## What it does\n\nIt kept notes.\n',
};
const feature = (id: string, status = 'released'): CoveredFeature => ({ id, key: `beacon/${id}`, title: id, domain: 'Orders', status, doors: [`pages: /${id}`] });
const bookOf = (files: Record<string, string>) => guideBook({ key: 'g1', address: 'shop/guide', href: '/w/shop/guide', version: '1', yaml: YAML, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)])) })!;

describe('whether a page may be out of date', () => {
  const book = bookOf(FILES);
  const seen = (page: string, more: Partial<SeenPage> = {}): [string, SeenPage] => [page, { page, since: '2026-11-01T00:00:00.000Z', ...more }];
  const input = (more: Partial<CoverageInput> = {}): CoverageInput => ({ book, features: [feature('orders'), feature('refunds'), feature('tips')], seen: new Map(['take-an-order', 'orders', 'refunds', 'old-notes'].map((p) => seen(p))), marks: new Map(), work: [], ties: new Map(), zone: 'America/Chicago', ...more });
  const shipped = (at: string, began: string) => ({ key: 'SW-1', features: ['beacon/orders'], at, began });

  test('finished work marks its page and the chapter that teaches it, a removed feature marks its page, and a feature with no page is listed', () => {
    const h = judge(input({ work: [shipped('2026-11-09T00:00:00.000Z', '2026-11-05T00:00:00.000Z')] }));
    expect(h.maybe.map((x) => [x.page, x.why])).toEqual([['orders', 'work'], ['old-notes', 'gone']]);
    expect(h.chapters).toMatchObject([{ page: 'take-an-order', state: 'maybe', why: 'work', part: 'Find it again' }]);
    expect(h.none.map((x) => x.feature.id)).toEqual(['tips']);
  });

  test('work that shipped with the words never marks them', () => {
    const h = judge(input({ work: [shipped('2026-11-01T06:00:00.000Z', '2026-10-28T00:00:00.000Z')] }));
    expect(h.right.map((x) => x.page)).toEqual(['orders', 'refunds']);
  });
});

/** What the catalog answers of the program: its one domain, and each feature by id. */
const catalog = (ids: readonly string[]) => (call: { readonly body?: string | undefined }): Response | undefined => {
  if (call.body?.includes(`"blueprint":"${DOMAIN_KIND}"`)) return Response.json({ rows: [{ key: 'beacon/orders', values: ['beacon/orders', 'Orders', 'Floor'] }] });
  if (call.body?.includes(`"blueprint":"${FEATURE_KIND}"`)) return Response.json({ rows: ids.map((id) => ({ key: `beacon/${id}`, values: [`beacon/${id}`, id, 'released', '2026-01-01', [`pages: /${id}`], 'beacon/orders', 'Orders', 'Floor', 'beacon'] })) });
  return undefined;
};

const floor = jobsWorld(async (t, { ada, wsId }) => {
  await t.ctx.db.query("update workspaces set program = 'beacon' where id = $1", [wsId]);
  expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Guide', yaml: YAML, pages: FILES }) })).status).toBe(201);
  await tell(t.ctx, ada.principal.orgId, { name: GUIDE_JOB, title: 'Guide', version: 1, owner: 'lead@example.com', runs: 'workspace', tools: 'hub: machine', model: 'claude-model', tested: 'passed' });
});

async function shopGuide() {
  const s = await floor();
  const p = s.ada.principal;
  const ws = (await accessibleWorkspaces(s.t.ctx.db, p)).find((w) => w.slug === 'shop-floor')!;
  return { ...s, p, ws, book: (await spaceGuide(s.t.ctx, p, ws))! };
}

describe('when a page was last right', () => {
  test('a door that moves or a film whose walk stops marks it until a person says it is right, and the same stop never marks it again', async () => {
    const s = await shopGuide();
    const db = s.t.ctx.db;
    const film = (look: string, broke?: string) => bookOf({ ...FILES, 'films/looks.json': JSON.stringify({ 'films/refund.mp4': { look, ...(broke ? { broke } : {}) } }) });
    const features = (door: string) => new Map([['refunds', { ...feature('refunds'), doors: [door] }]]);
    const read = async (b: ReturnType<typeof bookOf>, door = 'pages: /refunds') => (await seePages(db, s.p.orgId, b, features(door))).get('refunds')!;
    expect((await read(film('ff00ff00ff00ff00'))).picturesMoved).toBeUndefined();
    const stopped = film('ff00ff00ff00ff00', 'step 3');
    expect(await read(stopped)).toMatchObject({ broke: true });
    await markPage(db, s.p, stopped, 'refunds', 'right');
    expect((await read(stopped)).picturesMoved).toBeUndefined();
    expect((await read(stopped)).picturesMoved).toBeUndefined();
    expect((await read(stopped, 'pages: /money-back')).doorsMoved).toBeDefined();
  });

  test('someone outside the space reads none of its guide, and only who writes there says what a page is', async () => {
    const s = await shopGuide();
    const mark = (headers: Record<string, string>) => s.t.json('/api/v1/help/marks', { method: 'POST', headers, body: JSON.stringify({ space: 'shop-floor', page: 'orders', act: 'away' }) });
    const page = (headers: Record<string, string>) => s.t.json(`/api/v1/help/orders?guide=${s.book.address}`, { headers });
    expect((await page(s.bob.headers)).status).toBe(200);
    expect((await page(s.cy.headers)).status).toBe(403);
    expect((await mark(s.cy.headers)).status).toBeGreaterThanOrEqual(403);
    await s.t.ctx.db.query("update grants set role = 'viewer' where id = 'g-bob'");
    expect((await mark(s.bob.headers)).status).toBe(403);
    expect((await mark(s.ada.headers)).status).toBe(200);
  });
});

describe('the draft job', () => {
  test('it is handed each page that fell behind once, and a guide that owes nothing starts no run', async () => {
    const s = await shopGuide();
    s.net.also = catalog(['orders', 'refunds', 'tips']);
    const i = await installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: GUIDE_JOB });
    await switchInstall(s.t.ctx, s.p, i.id, true);
    const run = () => check(s.t.ctx, { install: i.id, person: null, schedule: '2026-11-09T07:00' }, s.p.orgId);
    expect((await run()).run).toBeDefined();
    const [fire] = await s.t.ctx.db.query<{ event: { data: { trigger: { read: string; pages: { page: string }[] } } } }>('select event from job_fires where install_id = $1', [i.id]);
    expect(fire!.event.data.trigger.read).toBe(`${s.book.address}/stale`);
    expect(fire!.event.data.trigger.pages.map((x) => x.page).sort()).toEqual(['feature:tips', 'old-notes']);
    expect((await run()).skipped).toBe('no page of its guide is owed');
  });
});
