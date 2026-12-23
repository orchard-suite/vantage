/** The program read (VAN-0003): one bounded card at program/<scope>, each part by #part, a rollup worst first, and the change since the caller's bookmark. */
import { describe, expect, test } from 'bun:test';
import { BUDGET } from '@vantage/mcp';
import { pageModel, world, type TestApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { move, put } from '../tracking/write.ts';
import { read } from '../text/read.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { write } from '../text/change.ts';
import { PROGRAM_PARTS } from './card.ts';
import { linkCommits } from '../tracking/commits.ts';
import { worstFirst, type Health, type ProgramRow } from './rollup.ts';
import { linesUpOf, programFacts, programFactsBoth, programFactsOf } from './facts.ts';
import { keepsBelow } from '../tracking/owner.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop risks\nkind: { prefix: RSK, name: Shop risks, base: risk }\nviews: []\n',
  'title: Shop requests\nkind: { prefix: ASK, name: Shop requests, base: request }\nviews: []\n',
];
const PROGRAMS = ['checkout', 'payments', 'search'];

/** A department over three programs, as ada, with the kinds the card reads. Teams are extra programs under it. */
async function shop(t: TestApp, teams: readonly string[] = []): Promise<Principal> {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [
    { id: 'shop', name: 'Shop', kind: 'department', steward: 'ada@example.com', facets: [], topics: {}, profile: { outcome: 'Shoppers pay in one step' } },
    ...[...PROGRAMS, ...teams].map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), kind: 'program', parent: 'shop', steward: 'ada@example.com', facets: [], profile: {}, topics: {} })),
  ]);
  return ada.principal;
}

const plain = world(async (t) => ({ a: await shop(t) }));

// Titles copied from another tracker keep the stored limit (VAN-0010), so a large program can still carry long ones.
const long = (s: string) => `${s} that carries a long title, the way a real roadmap item is written by people who want to be sure every reader knows what it means`;
// The card shows at most three rows a part and five programs, so a few more than that fill it as many would; risks read whole as twenty.
const large = world(async (t) => {
  const a = await shop(t, Array.from({ length: 4 }, (_, i) => `team-${String(i).padStart(2, '0')}`));
  let n = 0;
  const key = () => `k${n++}`;
  for (let i = 0; i < 4; i++) await put(t.ctx, a, { kind: 'SW', title: long(`Overdue work ${i}`), copied: true, labels: { due: '2026-01-05' }, scope: PROGRAMS[i % 3]! }, key());
  for (let i = 0; i < 6; i++) await put(t.ctx, a, { kind: 'PLAN', title: long(`Roadmap item ${i}`), copied: true, labels: { horizon: (['now', 'next', 'later'] as const)[i % 3]! }, scope: PROGRAMS[i % 3]! }, key());
  for (let i = 0; i < 4; i++) await put(t.ctx, a, { kind: 'PLANM', title: long(`Milestone ${i}`), copied: true, labels: { date: '2026-02-01' }, scope: 'payments' }, key());
  for (let i = 0; i < 25; i++) await put(t.ctx, a, { kind: 'RSK', title: long(`Risk ${i}`), copied: true, labels: { likelihood: 1 + (i % 5), impact: 5 }, scope: 'checkout' }, key());
  for (let i = 0; i < 4; i++) await put(t.ctx, a, { kind: 'ASK', title: long(`Request ${i}`), copied: true, scope: 'search' }, key());
  return { a };
});

async function seeded() {
  const t = await plain();
  return { t, a: t.made.a };
}

const text = async (t: TestApp, p: Principal, address: string) => (await read(t.ctx, p, [address])).text;

describe('the program read', () => {
  test('the card holds every part inside its budget on a large program, and each part names the call that reads more', async () => {
    const t = await large();
    const { a } = t.made;
    const card = (await read(t.ctx, a, ['program/shop'])).text;
    const body = card.slice(card.indexOf('\n') + 1);
    expect(body.length).toBeLessThanOrEqual(BUDGET.programChars);
    for (const h of ['## Epic and owner', '## Roadmap by horizon', '## Milestones', '## Critical path and slack', '## Chains held by an open wait', '## Overdue and aging', '## Questions and reviews waiting on people', '## Open risks by exposure', '## Requests not triaged', '## Proposals waiting', '## Open insights', "## Departures from the scope's standard", '## Agent load and spend', '## Programs under it, worst first']) expect(body).toContain(h);
    for (const part of ['roadmap', 'milestones', 'late', 'risks', 'requests', 'programs', 'since']) expect(body).toContain(`more: vantage_read program/shop#${part}`);
    expect(body).toContain('Outcome: Shoppers pay in one step');
  });

  // Each read of a department's card works out every program under it (VANW-1976), so the large program's reads are split across tests.
  test('on a large program the outline answers inside its budget, and a part reads whole, worst first', async () => {
    const t = await large();
    const { a } = t.made;
    expect((await outline(t.ctx, a, parseAddress('program/shop'))).length).toBeLessThanOrEqual(BUDGET.outlineChars);
    const risks = await text(t, a, 'program/shop#risks');
    expect(risks).toContain('25 open risks');
    const exposures = [...risks.matchAll(/exposure (\d+)/g)].map((m) => Number(m[1]));
    expect(exposures).toHaveLength(20);
    expect(exposures).toEqual([...exposures].sort((x, y) => y - x));
    expect(risks).toContain('5 more not shown');
  });

  test('a department lists the programs under it worst first, its own card rolls them up, and a program is never written', async () => {
    const { t, a } = await seeded();
    await put(t.ctx, a, { kind: 'SW', title: 'Settle refunds', labels: { due: '2026-01-05' }, scope: 'payments' }, 'p1');
    await put(t.ctx, a, { kind: 'ASK', title: 'A guest checkout', scope: 'checkout' }, 'c1');
    const programs = await text(t, a, 'program/shop#programs');
    const order = ['payments', 'checkout', 'search'].map((s) => programs.indexOf(`- ${s} `));
    expect(order.every((x) => x > 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(programs).toContain('payments Payments: at risk (1 item overdue)');
    expect(programs).toContain('checkout Checkout: watch (1 request not triaged)');
    expect(programs).toContain('search Search: on track');
    const card = await text(t, a, 'program/shop');
    expect(card).toContain('health: at risk');
    expect(card).toContain('1 overdue');
    // People read the same card at /program/<scope>, where each call to read more is a link.
    const ada = (await t.bearer('ada')).headers;
    const page = (await pageModel(t, '/program/shop', ada, 'text')).view;
    expect(page.body.html).toContain('Programs under it, worst first');
    expect(page.body.html).toContain('href="/program/payments"');
    expect(page.body.html).toContain('href="/program/shop?part=programs"');
    const one = (await pageModel(t, '/program/shop?part=late', ada, 'text')).view;
    expect(one.body.html).toContain('Settle refunds');
    expect(one.back?.href).toBe('/program/shop');
    // A program with nothing under it has no programs part to read.
    expect(await text(t, a, 'program/search#programs')).toContain('search has no scopes under it');
    // A program is read, never written, and a part it does not have is refused with the parts it has.
    const [refused] = await write(t.ctx, a, [{ address: 'program/shop', text: 'x' }], undefined, { surface: 'mcp' });
    expect(refused!.status).toBe('refused');
    expect((await read(t.ctx, a, ['program/shop#nope'])).text).toContain(`#${PROGRAM_PARTS[0]}`);
    expect((await read(t.ctx, a, ['program/nowhere'])).text).toContain('no scope nowhere');
  });

  test('the closing lag says how long released work took to close, by kind; #unreported reads the orphans', async () => {
    const { t, a } = await seeded();
    await put(t.ctx, a, { kind: 'PLAN', title: 'Prices answer from a cache', scope: 'checkout', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'c1');
    const released = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const commit = { sha: 'a'.repeat(40), at: released, title: 'cache prices', files: [{ path: 'src/a.ts' }], work: ['ADA-1'], meets: ['ADA-1#1'], release: { tag: 'v1.0.0', at: released } };
    await linkCommits(t.ctx, a.orgId, [{ repository: 'github.com/acme/shop', branch: 'main', head: commit.sha, commits: [commit] }], new Date().toISOString());
    expect(await text(t, a, 'program/checkout#closing')).toContain('- ada/shop-roadmap: 1 item, 2 days in the middle, 2 at most');
    expect(await text(t, a, 'program/checkout#unreported')).toContain('Orphans');
  });

  test('worst first orders by grade, then weight, then name', () => {
    const h = (grade: Health['grade'], weight: number): Health => ({ grade, weight, why: [] });
    const rows: ProgramRow[] = [
      { scope: 'a', name: 'Alpha', health: h('on track', 0) },
      { scope: 'b', name: 'Bravo', health: h('watch', 4) },
      { scope: 'c', name: 'Charlie', health: h('at risk', 3) },
      { scope: 'd', name: 'Delta', health: h('at risk', 9) },
      { scope: 'e', name: 'Echo', health: h('watch', 4) },
    ];
    expect(worstFirst(rows).map((r) => r.scope)).toEqual(['d', 'c', 'b', 'e', 'a']);
  });

  test('#since answers only what changed since the caller last read it, and each agent keeps its own bookmark', async () => {
    const { t, a } = await seeded();
    const row = await createAgent(t.ctx.db, { orgId: a.orgId, userId: a.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const bot: Principal = { ...a, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' };
    await put(t.ctx, a, { kind: 'SW', title: 'Cache the prices', scope: 'checkout' }, 's1');
    await put(t.ctx, a, { kind: 'SW', title: 'Search by size', scope: 'search' }, 's2');
    expect(await text(t, a, 'program/checkout')).toContain('1 change on 1 item in the last 7 days (you have not read it yet)');
    const first = await text(t, a, 'program/checkout#since');
    expect(first).toContain('ADA-1 Cache the prices (now open): created');
    expect(first).not.toContain('ADA-2');
    // The card counts; only #since moves the bookmark.
    expect(await text(t, a, 'program/checkout#since')).toContain('Nothing changed.');
    await move(t.ctx, a, 'ADA-1', { to: 'doing' }, 'm1');
    await move(t.ctx, a, 'ADA-2', { to: 'doing' }, 'm2');
    // A person who starts an item holds it: the move and the hold are two changes (VAN-3136).
    expect(await text(t, a, 'program/checkout')).toContain('2 changes on 1 item since you last read it');
    const next = await text(t, a, 'program/checkout#since');
    expect(next).toContain('ADA-1 Cache the prices (now doing): moved to doing');
    expect(next).not.toContain('created');
    // The agent acting for the same person has a bookmark of its own, so its first read still sees everything.
    expect(await text(t, bot, 'program/checkout#since')).toContain('ADA-1 Cache the prices (now doing): created, moved to doing');
    // A department's bookmark is its own, and covers its programs.
    expect(await text(t, a, 'program/shop#since')).toContain('2 items');
  });

  test('#since names the decision records written or changed since, in the registries of the program\'s own spaces', async () => {
    const { t, a } = await seeded();
    const ada = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await setWorkspaceScope(t.ctx.db, a.orgId, (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id, 'checkout');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
    expect(await text(t, a, 'program/checkout#since')).toContain('Nothing changed.');
    const record = '---\ntitle: Prices read from the cache\nstatus: accepted\ncategory: 3\ndecided: 2026-01-31\ndeciders: [ada@example.com]\n---\n\n## Context\n\nPrices were slow.\n\n## Decision\n\nEvery price reads from the cache.\n\n## Consequences\n\n### Benefits\n\nFast.\n\n### Costs\n\nA cache to keep.\n\n## Alternatives considered\n\n### Ask the database\n\nToo slow.\n';
    const [wrote] = await write(t.ctx, a, [{ address: 'SHOP', text: record }], undefined, { surface: 'mcp', message: 'Decided today' });
    expect(wrote).toMatchObject({ status: 'created' });
    // The card counts it, the read names it with the call that reads what it decides, and the next read is quiet again.
    expect(await text(t, a, 'program/checkout')).toContain('1 decision record written or changed since you last read it');
    const since = await text(t, a, 'program/checkout#since');
    expect(since).toContain('- record SHOP-3001 Prices read from the cache (now accepted)');
    expect(since).toContain('more: vantage_read SHOP-3001#decision');
    expect(await text(t, a, 'program/checkout#since')).toContain('Nothing changed.');
    // A program whose spaces hold no such registry hears nothing of it.
    expect(await text(t, a, 'program/search#since')).toContain('Nothing changed.');
  });

  test("a department's own read leaves out the work a space under it keeps, which its tree still counts", async () => {
    const { t, a } = await seeded();
    const ada = await t.bearer('ada');
    const home = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await setWorkspaceScope(t.ctx.db, a.orgId, (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [home.slug]))[0]!.id, 'shop');
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Payments', slug: 'pay' }) })).status).toBe(201);
    await t.ctx.db.query("update workspaces set scope = 'shop', program = 'payments' where slug = 'pay'");
    expect((await t.json('/api/v1/workspaces/pay/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Pay work\nkind: { prefix: PAYW, name: Pay work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    const due = { due: '2026-01-05' };
    await put(t.ctx, a, { kind: 'SW', title: 'The department keeps this', labels: due }, 'o1');
    await put(t.ctx, a, { kind: 'SW', title: 'Search keeps no space, so the department answers for it', labels: due, scope: 'search' }, 'o2');
    await put(t.ctx, a, { kind: 'SW', title: 'Filed here for the payments program', labels: due, scope: 'payments' }, 'o3');
    await put(t.ctx, a, { kind: 'PAYW', title: 'Kept in the payments space', labels: due, scope: 'payments' }, 'o4');
    // An item names whom it serves: kept in a program's space, one that names the department is the department's too.
    await put(t.ctx, a, { kind: 'PAYW', title: 'Kept in the payments space for the whole department', labels: due, scope: 'shop' }, 'o5');
    const titles = (f: Awaited<ReturnType<typeof programFacts>>) => f.overdue.rows.map((r) => r.title).sort();
    expect((await programFacts(t.ctx, a, 'shop')).overdue.total).toBe(5);
    expect(titles(await programFacts(t.ctx, a, 'shop', new Date(), true))).toEqual(['Kept in the payments space for the whole department', 'Search keeps no space, so the department answers for it', 'The department keeps this']);
    expect(titles(await programFacts(t.ctx, a, 'payments', new Date(), true))).toEqual(['Filed here for the payments program', 'Kept in the payments space', 'Kept in the payments space for the whole department']);
    expect([await keepsBelow(t.ctx.db, a.orgId, 'shop'), await keepsBelow(t.ctx.db, a.orgId, 'payments')]).toEqual([true, false]);
    // One read of several scopes answers each as its own read would, whole or its own work alone.
    const now = new Date();
    for (const own of [false, true]) {
      const all = await programFactsOf(t.ctx, a, ['shop', ...PROGRAMS], now, own);
      for (const s of ['shop', ...PROGRAMS]) expect(all.get(s)).toEqual(await programFacts(t.ctx, a, s, now, own));
    }
    // A pass that reads each scope whole and its own work beside it answers both as their own reads would, and the whole read says what lines up.
    const both = await programFactsBoth(t.ctx, a, ['shop', ...PROGRAMS], ['shop', ...PROGRAMS], now);
    const lined = await linesUpOf(t.ctx, a, ['shop', ...PROGRAMS]);
    for (const s of ['shop', ...PROGRAMS]) {
      expect(both.whole.get(s)).toEqual(await programFacts(t.ctx, a, s, now));
      expect(both.own.get(s)).toEqual(await programFacts(t.ctx, a, s, now, true));
      expect(both.whole.get(s)!.roadmap.length > 0).toBe(lined.has(s));
    }
    // Its Overview's moves list its own work; its health still counts the tree, and the program's row names the first move on the program's own Overview.
    const page = await (await t.app.request(`/w/${home.slug}`, { headers: { ...ada.headers, 'x-vantage-page': '1' } })).json();
    const data = (kind: string) => page.view.board.widgets.find((w: { kind: string }) => w.kind === kind).data;
    const moves = data('space-moves').moves;
    const overdue = [moves.lead, ...moves.lanes.do].find((m: { id: string } | undefined) => m?.id === 'overdue');
    expect([overdue.title, moves.own.endsWith('Each program keeps its own on its Overview, listed in Programs under it.')]).toEqual(['3 items are past due', true]);
    const health = data('space-health').health;
    expect([health.why.find((c: { text: string }) => c.text.endsWith('past due')).text, health.from.endsWith('and the 1 program under it')]).toEqual(['5 items past due', true]);
    expect(data('space-under').under.rows.find((r: { name: string }) => r.name === 'Payments')).toMatchObject({ href: '/w/pay', next: { title: 'Give it a roadmap', more: 2 } });
  });
});
