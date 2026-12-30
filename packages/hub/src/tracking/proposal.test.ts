/** Proposals (VAN-3028): an agent proposes what its delegation does not let it do alone; the hub shows it as a diff with the milestones before and after; its owner accepts all, some, or declines; it goes stale when an item it changes moves first. */
import { describe, expect, test } from 'bun:test';
import { tighten, world } from '../testing.ts';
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
import { settleAsks, settleMoved } from './ask-settle.ts';

/** A roadmap item's cost seen in use, as ORC-0072 asks of work filed from use. */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const KINDS = [
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SHOPW, name: Shop work, base: work-item }\nviews: []\n',
];

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

const proposal = (changes: string, reason = 'The cache work slipped two weeks.'): string => `Replan the checkout work.\n\n\`\`\`proposal\nreason: ${reason}\nevidence: [ADA-2#history]\nchanges:\n${changes}\n\`\`\`\n`;

const plan = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['file', 'status'], ends: nextYear });
  const a = ada.principal;
  await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: '2026-12-15' } }, 'm1');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices', owner: 'me', body: SEEN, labels: { start: '2026-11-01', end: '2026-12-10' } }, 'r1');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Read through the cache', owner: 'me', body: SEEN }, 'r2');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Retire the old reports', owner: 'me', body: SEEN }, 'r3');
  await link(t.ctx, a, 'ADA-2', { rel: 'toward', target: 'ADA-1' }, 'l1');
  return { ada, agent: row.id };
});

async function seeded() {
  const t = await plan();
  const { ada, agent } = t.made;
  const bot: Principal = { ...ada.principal, agent: { id: agent, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  return { t, ada, bot };
}

const CHANGES = `  - { id: c1, do: label, item: ADA-3, label: priority, to: high }
  - { id: c2, do: label, item: ADA-2, label: end, to: 2026-12-20 }
  - { id: c3, do: create, kind: PLAN, title: Warm the cache, labels: { priority: high } }
  - { id: c4, do: link, item: ADA-4, rel: waits-on, target: ADA-2 }
  - { id: c5, do: drop, item: ADA-4, note: Nobody reads them. }
  - { id: c6, do: order, item: ADA-3, place: first }`;

describe('proposals', () => {
  test('an agent refused a change proposes it; the hub shows a diff against the plan now with the milestones before and after, and tells the owner', async () => {
    const { t, ada, bot } = await seeded();
    expect((await refusal(put(t.ctx, bot, { item: 'ADA-2', labels: { end: '2026-12-20' } }, 'x1'))).message).toContain('you may propose it');
    expect((await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: proposal(CHANGES) }, 'p1')).line).toContain('created ADA-5');
    const p = await findItem(t.ctx, ada.principal, 'ADA-5');
    expect(p.item.owner).toEqual({ kind: 'user', id: ada.principal.userId });
    const diff = (await itemPart(t.ctx, ada.principal, 'ADA-5', 'diff'))!;
    expect(diff).toContain('ADA-5 proposes 6 changes to the plan as it stands now');
    expect(diff).toContain('c1  ADA-3 priority: none → high');
    expect(diff).toContain('c2  ADA-2 end: 2026-12-10 → 2026-12-20');
    expect(diff).toContain('c3  new PLAN item: Warm the cache (priority high)');
    expect(diff).toContain('c5  ADA-4 dropped: planned → dropped (Nobody reads them.)');
    expect(diff).toContain('ADA-1 Checkout ready: on track → at risk (ADA-2: it ends 2026-12-20, after 2026-12-15)');
    const told = await t.ctx.db.query<{ kind: string; title: string }>('select kind, title from notifications where user_id = $1 and kind = $2', [ada.principal.userId, 'waiting']);
    expect(told.map((n) => n.title)).toEqual(['ADA-5 needs you: Move the cache work']);
    // A change that names nothing is refused at the write.
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Bad', body: proposal('  - { id: c1, do: label, item: PLAN-99, label: priority, to: high }') }, 'p2'))).message).toContain('change c1: no item PLAN-99');
    // A horizon is worked out, never proposed (VAN-3211): the change that set one is refused with the one that moves work into a plan.
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Sooner', body: proposal('  - { id: c1, do: horizon, item: ADA-3, to: now }') }, 'p3'))).message).toContain('do: plan');
  });

  test('work with no type gets in by no door: a new item, a proposal of one, and a change that clears it are refused, and a split takes its source\'s', async () => {
    const { t, ada, bot } = await seeded();
    tighten(t.ctx);
    const a = ada.principal;
    const none = await refusal(put(t.ctx, a, { kind: 'PLAN', title: 'Warm the cache' }, 'w1'));
    expect([none.status, none.message]).toEqual([400, expect.stringMatching(/needs its type: story .*, bug .*, task .*labels: \{ type: story \}/)]);
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Warm it', body: proposal(CHANGES) }, 'w2'))).message).toContain('change c3: a new');
    const made = (await put(t.ctx, a, { kind: 'PLAN', title: 'Warm the cache', labels: { type: 'bug' } }, 'w3')).key;
    expect((await refusal(put(t.ctx, a, { item: made, labels: { type: null } }, 'w4'))).message).toContain('never cleared');
    await runAction(t.ctx, a, { item: made, split: { into: [{ title: 'Warm the list prices' }, { title: 'Warm the sale prices', labels: { type: 'task' } }], note: 'Two caches.' } });
    const types = await t.ctx.db.query<{ type: string }>("select labels ->> 'type' as type from items where title like 'Warm the % prices' order by number");
    expect(types.map((r) => r.type)).toEqual(['bug', 'task']);
  });

  test('the owner accepts some changes by id; each lands as an ordinary event naming the proposal, and an agent never accepts', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: proposal(CHANGES) }, 'p1');
    expect((await refusal(runAction(t.ctx, bot, { item: 'ADA-5', accept: true }))).message).toContain('an agent never accepts a proposal');
    const done = await runAction(t.ctx, ada.principal, { item: 'ADA-5', accept: ['c1', 'c2', 'c3'] });
    expect(done.line).toBe('ADA-5 accepted 3 of 6 changes (c1, c2, c3); each landed as its own event naming ADA-5, and made ADA-6');
    expect((await findItem(t.ctx, ada.principal, 'ADA-3')).item.labels['priority']).toBe('high');
    expect((await findItem(t.ctx, ada.principal, 'ADA-2')).item.labels['end']).toBe('2026-12-20');
    expect((await findItem(t.ctx, ada.principal, 'ADA-4')).item.state).toBe('planned');
    expect((await findItem(t.ctx, ada.principal, 'ADA-6')).item.title).toBe('Warm the cache');
    const prop = (await findItem(t.ctx, ada.principal, 'ADA-5')).item;
    expect(prop.state).toBe('accepted');
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'ADA-3'))).lines[0]).toContain('ada@example.com accepting ADA-5: changed its priority');
    const named = await t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_events where proposal = $1', [prop.id]);
    expect(named[0]!.n).toBe(3);
  });

  test('a change goes stale only when what it reads moves, and its owner accepts it as it reads now (VAN-3177)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Later end', body: proposal('  - { id: c1, do: label, item: ADA-2, label: end, to: 2026-12-20 }\n  - { id: c2, do: label, item: ADA-3, label: priority, to: low }') }, 'p1');
    // A link, a title, or another label on the item leaves the change fresh.
    await link(t.ctx, ada.principal, 'ADA-2', { rel: 'relates', target: 'ADA-3' }, 'l1');
    await put(t.ctx, ada.principal, { item: 'ADA-3', title: 'Warm the cache sooner' }, 'x0');
    expect((await itemPart(t.ctx, ada.principal, 'ADA-5', 'diff'))!).not.toContain('stale');
    // The label the change reads moving makes it stale, and the diff says so with the value now.
    await put(t.ctx, ada.principal, { item: 'ADA-2', labels: { end: '2026-12-12' } }, 'x1');
    const diff = (await itemPart(t.ctx, ada.principal, 'ADA-5', 'diff'))!;
    expect(diff).toContain('c1  ADA-2 end: 2026-12-12 → 2026-12-20');
    expect(diff).toContain('stale: ADA-2 moved since it was proposed; each change above reads against the plan now');
    // Its owner accepts it as it reads now, in one act: the plan now becomes its footing.
    expect((await runAction(t.ctx, ada.principal, { item: 'ADA-5', accept: true })).line).toContain('accepted 2 of 2 changes (c1, c2) as it reads now, after ADA-2 moved');
    expect((await findItem(t.ctx, ada.principal, 'ADA-2')).item.labels['end']).toBe('2026-12-20');
    expect((await findItem(t.ctx, ada.principal, 'ADA-3')).item.labels['priority']).toBe('low');
    const p = await findItem(t.ctx, ada.principal, 'ADA-5');
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where item_id = $1 and type = 'against'", [p.item.id]))[0]!.n).toBe(2);
  });

  test('a proposal whose every change is already so withdraws itself (VAN-3177)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Sooner', body: proposal('  - { id: c1, do: label, item: ADA-3, label: priority, to: low }\n  - { id: c2, do: label, item: ADA-2, label: end, to: 2026-12-20 }') }, 'p1');
    // One change made by hand leaves it open; the last one withdraws it in the same write.
    await put(t.ctx, ada.principal, { item: 'ADA-3', labels: { priority: 'low' } }, 'x1');
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.state).toBe('open');
    expect((await put(t.ctx, ada.principal, { item: 'ADA-2', labels: { end: '2026-12-20' } }, 'x2')).line).toContain('ADA-5 withdrawn, every change it makes is already so');
    const p = (await findItem(t.ctx, ada.principal, 'ADA-5')).item;
    expect(p.state).toBe('withdrawn');
  });

  test('a change whose work closed is left out, the rest is still accepted, and a proposal with nothing left withdraws itself (VAN-3177)', async () => {
    const { t, ada, bot } = await seeded();
    const split = '{ id: c1, do: split, item: ADA-4, into: [{ title: Retire the sales report }, { title: Retire the stock report }] }';
    await put(t.ctx, bot, { kind: 'PROP', title: 'Split the reports', body: proposal(`  - ${split}\n  - { id: c2, do: order, item: ADA-4, place: first }`) }, 'p1');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Split the reports, warm the cache', body: proposal(`  - ${split}\n  - { id: c2, do: create, kind: PLAN, title: Warm the cache }`) }, 'p2');
    // A change its owner may not see is never read as over.
    await t.bearer('bob');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Split them for Bob', owner: 'bob@example.com', body: proposal(`  - ${split}`) }, 'p3');
    await settleMoved(t.ctx);
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.state).toBe('open');
    await move(t.ctx, ada.principal, 'ADA-4', { to: 'dropped', note: 'Nobody reads them.' }, 'd1');
    // Both its changes are over: the pass that follows the feed closes it, and says why.
    expect((await settleMoved(t.ctx))?.['spent-proposals']).toEqual({ acted: 1, told: 0 });
    expect((await findItem(t.ctx, ada.principal, 'ADA-7')).item.state).toBe('open');
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.state).toBe('withdrawn');
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'ADA-5'))).lines.join('\n')).toContain('nothing in it is left to accept (VAN-3177): c1, ADA-4 is dropped, which is closed');
    // One change still fits: it waits for its owner, who accepts what is left in one press.
    expect((await findItem(t.ctx, ada.principal, 'ADA-6')).item.state).toBe('open');
    expect((await itemPart(t.ctx, ada.principal, 'ADA-6', 'diff'))!).toContain('c1  left out, it can no longer be made: ADA-4 is dropped');
    expect((await refusal(runAction(t.ctx, ada.principal, { item: 'ADA-6', accept: ['c1'] }))).message).toContain('change c1: ADA-4 is dropped');
    expect((await runAction(t.ctx, ada.principal, { item: 'ADA-6', accept: true })).line).toContain('accepted 1 of 2 changes (c2)');
    // Work that closes after it was accepted is no change left out: its diff says what was asked.
    const answered = (await itemPart(t.ctx, ada.principal, 'ADA-6', 'diff'))!;
    expect(answered).toContain('c1  split ADA-4, as it was proposed; the plan moved on since: ADA-4 is dropped');
    expect(answered).not.toContain('left out');
    expect((await settleAsks(t.ctx))['spent-proposals']).toBeUndefined();
  });

  test('an agent\'s proposal to file or size work waits on nobody: the hub applies it and keeps a value set since, and one with a drop waits on its owner (VAN-3186)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Warm the cache' }, 'w1');
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Cool the cache' }, 'w2');
    await put(t.ctx, bot, { item: 'ADA-5', labels: { size: 'small' } }, 's1');
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.labels['size']).toBe('S');
    // One size on an item with none, one on the item sized since; then a size and a drop, which stays its owner's.
    await put(t.ctx, bot, { kind: 'PROP', title: 'Size the cache work', body: proposal('  - { id: c1, do: label, item: ADA-6, label: size, to: large }\n  - { id: c2, do: label, item: ADA-5, label: size, to: large }') }, 'p1');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Move the cache work', body: proposal('  - { id: c1, do: label, item: ADA-6, label: size, to: small }\n  - { id: c2, do: drop, item: ADA-3, note: Nobody needs it. }') }, 'p2');
    // A hub whose pass never ran, or ran by other rules, settles every open item once (VANW-6462).
    expect((await settleMoved(t.ctx))?.['agent-files-alone']).toEqual({ acted: 1, told: 1 });
    expect((await findItem(t.ctx, ada.principal, 'ADA-6')).item.labels['size']).toBe('L');
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.labels['size']).toBe('S');
    expect((await findItem(t.ctx, ada.principal, 'ADA-3')).item.state).toBe('planned');
    expect((await findItem(t.ctx, ada.principal, 'ADA-7')).item.class).toBe('done');
    expect((await findItem(t.ctx, ada.principal, 'ADA-8')).item.class).toBe('not-started');
    expect((await settleAsks(t.ctx))['agent-files-alone']).toEqual({ acted: 0, told: 0 });
  });

  test('the list of kinds names each kind by its address, so a job finds the type whose base is proposal and files in it', async () => {
    const { t, ada, bot } = await seeded();
    const kinds = (await t.json('/api/v1/kinds', { headers: ada.headers })).body['kinds'] as { address: string; base: string }[];
    const type = kinds.find((k) => k.base === 'proposal')!;
    const one = (await t.json(`/api/v1/kinds/${type.address.replace('/', ':')}`, { headers: ada.headers })).body['kind'] as { address: string; name: string };
    expect(one).toMatchObject({ address: type.address, name: 'Shop proposals' });
    expect((await put(t.ctx, bot, { kind: type.address, title: 'Move the cache work', body: proposal(CHANGES) }, 'by-address')).line).toContain('created ADA-5');
  });

  test('a person declines with a note; an agent may not', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, bot, { kind: 'PROP', title: 'Drop the reports', body: proposal('  - { id: c1, do: drop, item: ADA-4 }') }, 'p1');
    expect((await refusal(move(t.ctx, bot, 'ADA-5', { to: 'declined', note: 'No.' }, 'd1'))).message).toContain('for people only');
    expect((await move(t.ctx, ada.principal, 'ADA-5', { to: 'declined', note: 'The reports still have readers.' }, 'd2')).line).toContain('ADA-5 moved open → declined');
    expect((await findItem(t.ctx, ada.principal, 'ADA-4')).item.state).toBe('planned');
  });

  test('a report change closes shipped work nobody holds: its owner accepts it, the proof links, and the item is done on their word (VAN-3118)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Alert on a price change', body: 'Alert when a price moves.\n\n## Done when\n\n- The alert is live.\n' }, 'w1');
    await move(t.ctx, ada.principal, 'ADA-5', { to: 'doing' }, 'w2');
    const report = (note: string) => proposal(`  - { id: c1, do: report, item: ADA-5, note: ${note}, proof: [ADA-2] }`, 'Shipped and nobody reported it done.');
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Close shipped work', body: report("''") }, 'p0'))).message).toContain('a report says why the work is done');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close shipped work', body: report('The alert rule is live and its release shipped.') }, 'p1');
    expect((await itemPart(t.ctx, ada.principal, 'ADA-6', 'diff'))!).toContain('c1  ADA-5 reported done: doing → done (The alert rule is live and its release shipped.), proof ADA-2');
    expect((await runAction(t.ctx, ada.principal, { item: 'ADA-6', accept: true })).line).toContain('accepted 1 of 1 change');
    const w = (await findItem(t.ctx, ada.principal, 'ADA-5')).item;
    expect(w.state).toBe('done');
    expect(w.grade).toBe('attested');
    const plan1 = (await findItem(t.ctx, ada.principal, 'ADA-2')).item.id;
    expect(w.links.some((l) => l.rel === 'proof' && l.target === plan1)).toBe(true);
    expect((await history(t.ctx, await findItem(t.ctx, ada.principal, 'ADA-5'))).lines.join('\n')).toContain('The alert rule is live and its release shipped.');
  });

  test('a report cites a commit its item already holds by a short hash, and is refused one it does not hold (VAN-3118)', async () => {
    const { t, ada, bot } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Alert on a price change' }, 'w1');
    await move(t.ctx, ada.principal, 'ADA-5', { to: 'doing' }, 'w2');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const source = (await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) })).body['id'] as string;
    const sha = 'a'.repeat(40);
    const commits = [{ sha, at: '2026-11-01T10:00:00Z', title: 'alert on a price change', files: [{ path: 'src/alert.ts' }], work: ['ADA-5'], release: { tag: 'v1.0.0', at: '2026-11-02T12:00:00Z' } }];
    expect((await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: sha, commits }] }) })).status).toBe(202);
    await createWorker(t.ctx).drain();
    const held = (await findItem(t.ctx, ada.principal, 'ADA-5')).item.links.find((l) => l.rel === 'proof' && l.target.startsWith('commit:'))!.target;
    const report = (proof: string) => proposal(`  - { id: c1, do: report, item: ADA-5, note: The alert shipped in v1.0.0., proof: ['${proof}'] }`, 'Shipped and nobody reported it done.');
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: report(`commit:github.com/acme/shop@${'b'.repeat(8)}`) }, 'p0'))).message).toContain('ADA-5 holds no commit github.com/acme/shop@bbbbbbbb');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: report(`commit:github.com/acme/shop@${sha.slice(0, 8)}`) }, 'p1');
    expect((await runAction(t.ctx, ada.principal, { item: 'ADA-6', accept: true })).line).toContain('accepted 1 of 1 change');
    const w = (await findItem(t.ctx, ada.principal, 'ADA-5')).item;
    expect(w.state).toBe('done');
    expect(w.links.filter((l) => l.rel === 'proof' && l.target.startsWith('commit:')).map((l) => l.target)).toEqual([held]);
  });

  test('a report on work its accepter does not answer for is refused, and the work stays where it was', async () => {
    const { t, ada, bot } = await seeded();
    await t.bearer('bob');
    await put(t.ctx, ada.principal, { kind: 'SHOPW', title: 'Warm the cache', owner: 'bob@example.com' }, 'w1');
    await move(t.ctx, ada.principal, 'ADA-5', { to: 'doing' }, 'w2');
    await release(t.ctx, ada.principal, 'ADA-5', 'me', 'w3');
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close it', body: proposal('  - { id: c1, do: report, item: ADA-5, note: It shipped. }') }, 'p1');
    expect((await refusal(runAction(t.ctx, ada.principal, { item: 'ADA-6', accept: true }))).message).toContain('cannot be reported done');
    expect((await findItem(t.ctx, ada.principal, 'ADA-5')).item.state).toBe('open');
    // Beside a change that can land, it is left out and the rest go on.
    await put(t.ctx, bot, { kind: 'PROP', title: 'Close both', body: proposal('  - { id: c1, do: report, item: ADA-5, note: It shipped. }\n  - { id: c2, do: drop, item: ADA-4 }') }, 'p2');
    expect((await runAction(t.ctx, ada.principal, { item: 'ADA-7', accept: true })).line).toContain('accepted 1 of 2 changes (c2); left out c1 (ADA-5 cannot be reported done');
    expect([(await findItem(t.ctx, ada.principal, 'ADA-5')).item.state, (await findItem(t.ctx, ada.principal, 'ADA-4')).item.class]).toEqual(['open', 'parked']);
  });
});
