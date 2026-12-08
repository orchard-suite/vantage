/** Proposals (VAN-3028): an agent proposes what its delegation does not let it do alone; the hub shows it as a diff with the milestones before and after; its owner accepts all, some, or declines; it goes stale when an item it changes moves first. */
import { describe, expect, test } from 'bun:test';
import { itemPage, testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { history } from './read.ts';
import { link, move, put, release } from './write.ts';
import { grantStanding } from './standing-write.ts';
import { itemPart } from '../text/items.ts';
import { runAction } from '../mcp/item-tools.ts';
import { createWorker } from '../worker/loop.ts';

const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SHOPW, name: Shop work, base: work-item }\nviews: []\n',
];

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

const proposal = (changes: string, reason = 'The cache work slipped two weeks.'): string => `Replan the checkout work.\n\n\`\`\`proposal\nreason: ${reason}\nevidence: [PLAN-1#history]\nchanges:\n${changes}\n\`\`\`\n`;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['file', 'status'], ends: nextYear });
  const a = ada.principal;
  await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: '2026-12-15' } }, 'm1');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices', labels: { horizon: 'now', start: '2026-11-01', end: '2026-12-10' } }, 'r1');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Read through the cache', labels: { horizon: 'later' } }, 'r2');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Retire the old reports', labels: { horizon: 'next' } }, 'r3');
  await link(t.ctx, a, 'PLAN-1', { rel: 'toward', target: 'PLANM-1' }, 'l1');
  return { t, ada, bot };
}

const CHANGES = `  - { id: c1, do: horizon, item: PLAN-2, to: now }
  - { id: c2, do: label, item: PLAN-1, label: end, to: 2026-12-20 }
  - { id: c3, do: create, kind: PLAN, title: Warm the cache, labels: { horizon: now } }
  - { id: c4, do: link, item: PLAN-3, rel: waits-on, target: PLAN-1 }
  - { id: c5, do: drop, item: PLAN-3, note: Nobody reads them. }
  - { id: c6, do: order, item: PLAN-2, place: first }`;

describe('proposals', () => {
  test('an agent refused a change proposes it; the hub shows a diff against the plan now with the milestones before and after, and tells the owner', async () => {
    const { t, ada, bot } = await seeded();
    expect((await refusal(put(t.ctx, bot, { item: 'PLAN-1', labels: { end: '2026-12-20' } }, 'x1'))).message).toContain('you may propose it');
    expect((await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: proposal(CHANGES) }, 'p1')).line).toContain('created PROP-1');
    const p = await findItem(t.ctx, ada.principal, 'PROP-1');
    expect(p.item.owner).toEqual({ kind: 'user', id: ada.principal.userId });
    const diff = (await itemPart(t.ctx, ada.principal, 'PROP-1', 'diff'))!;
    expect(diff).toContain('PROP-1 proposes 6 changes to the plan as it stands now');
    expect(diff).toContain('c1  PLAN-2 horizon: later → now');
    expect(diff).toContain('c2  PLAN-1 end: 2026-12-10 → 2026-12-20');
    expect(diff).toContain('c3  new PLAN item: Warm the cache (horizon now)');
    expect(diff).toContain('c5  PLAN-3 dropped: planned → dropped (Nobody reads them.)');
    expect(diff).toContain('PLANM-1 Checkout ready: on track → at risk (PLAN-1: it ends 2026-12-20, after 2026-12-15)');
    const told = await t.ctx.db.query<{ kind: string; title: string }>('select kind, title from notifications where user_id = $1 and kind = $2', [ada.principal.userId, 'waiting']);
    expect(told.map((n) => n.title)).toEqual(['PROP-1 needs you: Move the cache work']);
    // The item page shows the diff, and its owner a form that accepts the changes they check.
    const slug = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where scope = 'payments'"))[0]!.slug;
    const page = await itemPage(t, `/w/${slug}/work/PROP-1`, ada.headers);
    expect(page.proposal?.open).toBe(true);
    expect(page.proposal?.view.lenses.flatMap((l) => l.lines).join('\n')).toContain('PLANM-1 Checkout ready: on track → at risk');
    // A change that names nothing is refused at the write.
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Bad', body: proposal('  - { id: c1, do: horizon, item: PLAN-99, to: now }') }, 'p2'))).message).toContain('change c1: no item PLAN-99');
  });

  test('the owner accepts some changes by id; each lands as an ordinary event naming the proposal, and an agent never accepts', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: proposal(CHANGES) }, 'p1');
    expect((await refusal(runAction(t.ctx, bot, { item: 'PROP-1', accept: true }))).message).toContain('an agent never accepts a proposal');
    const done = await runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: ['c1', 'c2', 'c3'] });
    expect(done.line).toBe('PROP-1 accepted 3 of 6 changes (c1, c2, c3); each landed as its own event naming PROP-1, and made PLAN-4');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-2')).item.labels['horizon']).toBe('now');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-1')).item.labels['end']).toBe('2026-12-20');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-3')).item.state).toBe('planned');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-4')).item.title).toBe('Warm the cache');
    const prop = (await findItem(t.ctx, ada.principal, 'PROP-1')).item;
    expect(prop.state).toBe('accepted');
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'PLAN-2'))).lines[0]).toContain('ada@example.com accepting PROP-1: changed its horizon');
    const named = await t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_events where proposal = $1', [prop.id]);
    expect(named[0]!.n).toBe(3);
  });

  test('a proposal goes stale when an item it changes moves first, and refuses acceptance until it is made again', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Later end', body: proposal('  - { id: c1, do: label, item: PLAN-1, label: end, to: 2026-12-20 }\n  - { id: c2, do: horizon, item: PLAN-2, to: next }') }, 'p1');
    await put(t.ctx, ada.principal, { item: 'PLAN-1', labels: { end: '2026-12-12' } }, 'x1');
    expect((await itemPart(t.ctx, ada.principal, 'PROP-1', 'diff'))!).toContain('stale: PLAN-1 moved since it was proposed');
    const stale = await refusal(runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: ['c2'] }));
    expect(stale.message).toContain('PROP-1 is stale: PLAN-1 moved since it was proposed');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-2')).item.labels['horizon']).toBe('later');
    // Made again against the plan now, it is accepted.
    const body = proposal('  - { id: c1, do: label, item: PLAN-1, label: end, to: 2026-12-20 }\n  - { id: c2, do: horizon, item: PLAN-2, to: next }', 'The end moved again.');
    await put(t.ctx, bot, { item: 'PROP-1', body }, 'p2');
    expect((await runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: true })).line).toContain('accepted 2 of 2 changes');
  });

  test('a person declines with a note; an agent may not', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Drop the reports', body: proposal('  - { id: c1, do: drop, item: PLAN-3 }') }, 'p1');
    expect((await refusal(move(t.ctx, bot, 'PROP-1', { to: 'declined', note: 'No.' }, 'd1'))).message).toContain('for people only');
    expect((await move(t.ctx, ada.principal, 'PROP-1', { to: 'declined', note: 'The reports still have readers.' }, 'd2')).line).toContain('PROP-1 moved open → declined');
    expect((await findItem(t.ctx, ada.principal, 'PLAN-3')).item.state).toBe('planned');
  });

  test('a report change closes shipped work nobody holds: its owner accepts it, the proof links, and the item is done on their word (VAN-3118)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Alert on a price change', body: 'Alert when a price moves.\n\n## Done when\n\n- The alert is live.\n' }, 'w1');
    await move(t.ctx, ada.principal, 'SHOPW-1', { to: 'doing' }, 'w2');
    const report = (note: string) => proposal(`  - { id: c1, do: report, item: SHOPW-1, note: ${note}, proof: [PLAN-1] }`, 'Shipped and nobody reported it done.');
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Close shipped work', body: report("''") }, 'p0'))).message).toContain('a report says why the work is done');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close shipped work', body: report('The alert rule is live and its release shipped.') }, 'p1');
    expect((await itemPart(t.ctx, ada.principal, 'PROP-1', 'diff'))!).toContain('c1  SHOPW-1 reported done: doing → done (The alert rule is live and its release shipped.), proof PLAN-1');
    expect((await runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: true })).line).toContain('accepted 1 of 1 change');
    const w = (await findItem(t.ctx, ada.principal, 'SHOPW-1')).item;
    expect(w.state).toBe('done');
    expect(w.grade).toBe('attested');
    const plan1 = (await findItem(t.ctx, ada.principal, 'PLAN-1')).item.id;
    expect(w.links.some((l) => l.rel === 'proof' && l.target === plan1)).toBe(true);
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'SHOPW-1'))).lines.join('\n')).toContain('The alert rule is live and its release shipped.');
  });

  test('a report cites a commit its item already holds by a short hash, and is refused one it does not hold (VAN-3118)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Alert on a price change' }, 'w1');
    await move(t.ctx, ada.principal, 'SHOPW-1', { to: 'doing' }, 'w2');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const source = (await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) })).body['id'] as string;
    const sha = 'a'.repeat(40);
    const commits = [{ sha, at: '2026-11-01T10:00:00Z', title: 'alert on a price change', files: [{ path: 'src/alert.ts' }], work: ['SHOPW-1'], release: { tag: 'v1.0.0', at: '2026-11-02T12:00:00Z' } }];
    expect((await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: sha, commits }] }) })).status).toBe(202);
    await createWorker(t.ctx).drain();
    const held = (await findItem(t.ctx, ada.principal, 'SHOPW-1')).item.links.find((l) => l.rel === 'proof' && l.target.startsWith('commit:'))!.target;
    const report = (proof: string) => proposal(`  - { id: c1, do: report, item: SHOPW-1, note: The alert shipped in v1.0.0., proof: ['${proof}'] }`, 'Shipped and nobody reported it done.');
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: report(`commit:github.com/acme/shop@${'b'.repeat(8)}`) }, 'p0'))).message).toContain('SHOPW-1 holds no commit github.com/acme/shop@bbbbbbbb');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: report(`commit:github.com/acme/shop@${sha.slice(0, 8)}`) }, 'p1');
    expect((await runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: true })).line).toContain('accepted 1 of 1 change');
    const w = (await findItem(t.ctx, ada.principal, 'SHOPW-1')).item;
    expect(w.state).toBe('done');
    expect(w.links.filter((l) => l.rel === 'proof' && l.target.startsWith('commit:')).map((l) => l.target)).toEqual([held]);
  });

  test('a report on work its accepter does not answer for is refused, and the work stays where it was', async () => {
    const { t, ada, bot } = await seeded();
    await t.bearer('bob');
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Warm the cache', owner: 'bob@example.com' }, 'w1');
    await move(t.ctx, ada.principal, 'SHOPW-1', { to: 'doing' }, 'w2');
    await release(t.ctx, ada.principal, 'SHOPW-1', 'me', 'w3');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: proposal('  - { id: c1, do: report, item: SHOPW-1, note: It shipped. }') }, 'p1');
    expect((await refusal(runAction(t.ctx, ada.principal, { item: 'PROP-1', accept: true }))).message).toContain('cannot be reported done');
    expect((await findItem(t.ctx, ada.principal, 'SHOPW-1')).item.state).toBe('open');
  });
});
