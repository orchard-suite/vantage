/** Insights in the hub (VAN-3032): raised to the scope's steward with evidence, told through a notice, never raised twice, not again once dismissed until the facts change, ended by what it became, listed for the program read, filed by an agent, and queued by events with a nightly net. */
import { describe, expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { hold, link, move, put } from '../tracking/write.ts';
import { ask } from '../tracking/questions.ts';
import { mine } from '../tracking/mine.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { bodyOf } from '../tracking/read.ts';
import type { Detector, Finding } from './detector.ts';
import { sproutCorrections } from './detectors/sprout-corrections.ts';
import { runDetectors } from './run.ts';
import { finderScores } from './score.ts';
import { openInsights } from './insight.ts';

const KINDS = [
  'title: Shop insights\nkind: { prefix: INS, name: Shop insights, base: insight }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop risks\nkind: { prefix: RSK, name: Shop risks, base: risk }\nviews: []\n',
];
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

const payments = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
  return { ada, bob };
});

async function seeded() {
  const t = await payments();
  const { ada, bob } = t.made;
  return { t, ada, bob, a: ada.principal };
}

/** A detector whose finding is whatever the test says now. */
function fixed(found: () => Finding[]): Detector {
  return { id: 'test-detector', about: 'what the test says is wrong', detect: () => found() };
}
const finding = (facts: Record<string, string | number>, severity: Finding['severity'] = 'medium'): Finding => ({ subject: 'SW-1', scope: 'payments', title: 'SW-1 looks stuck', severity, evidence: [{ line: 'no event for 20 days', address: 'SW-1#history' }], facts });

describe('insights', () => {
  test('a finder whose findings people leave for a week is turned off: its open cards are dismissed with the reason, their owner is told, it raises nothing more, and an admin turns it on again', async () => {
    const { t, a, ada } = await seeded();
    const many = fixed(() => Array.from({ length: 10 }, (_, n) => ({ ...finding({ last: '2026-11-01' }), subject: `SW-${n + 1}` })));
    expect((await runDetectors(t.ctx, a.orgId, 'event', [many])).raised).toHaveLength(10);
    const later = new Date(Date.now() + 8 * 86_400_000);
    expect((await runDetectors(t.ctx, a.orgId, 'event', [many], later)).raised).toEqual([]);
    const card = await findItem(t.ctx, a, 'ADA-1');
    expect(card.item.state).toBe('dismissed');
    const note = (await t.ctx.db.query<{ note: string }>("select data ->> 'note' as note from item_events where item_id = $1 and type = 'moved'", [card.item.id]))[0]!.note;
    expect(note).toContain('Turned off: Vantage stopped looking for when what the test says is wrong. Of its last 10 findings, people acted on 0 and dismissed or left 10');
    expect((await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'insight' and title like 'Vantage stopped%'", [a.userId])).map((r) => r.title)).toEqual(['Vantage stopped looking for when what the test says is wrong']);
    // What the hub closed when it turned the finder off still counts as left, never as the hub's own ending.
    expect((await finderScores(t.ctx.db, a.orgId, [many], {}, { now: later }))[0]).toMatchObject({ made: 10, ignored: 10, ended: 0 });
    const scores = (await t.json('/api/v1/insights/finders', { headers: ada.headers })).body['finders'] as { id: string; off: { reason: string } | null }[];
    expect(scores.find((s) => s.id === 'owed-work')!.off!.reason).toContain('Retired:');
    expect((await t.json('/api/v1/admin/finders/test-detector/on', { method: 'POST', headers: ada.headers })).status).toBe(200);
    // On again, its score starts over, and it raises what it finds.
    expect((await runDetectors(t.ctx, a.orgId, 'event', [many], later)).raised).toHaveLength(10);
  }, 30_000);

  test("a finding is raised once to the scope's steward with its evidence and a notice; dismissed, it comes back only when its facts change", async () => {
    const { t, a } = await seeded();
    const r = await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [finding({ last: '2026-11-01' })])]);
    expect(r.raised).toEqual(['ADA-1']);
    const f = await findItem(t.ctx, a, 'ADA-1');
    expect(f.item.owner).toEqual({ kind: 'user', id: a.userId });
    expect(f.item.scope).toBe('payments');
    expect(f.item.labels).toMatchObject({ detector: 'test-detector', subject: 'SW-1', severity: 'medium' });
    const body = await bodyOf(t.ctx, f.item);
    expect(body).toContain('- no event for 20 days (`SW-1#history`)');
    expect(body).toContain('- last: 2026-11-01');
    const told = await t.ctx.db.query<{ kind: string; title: string }>("select kind, title from notifications where user_id = $1 and kind = 'insight'", [a.userId]);
    expect(told.map((n) => n.title)).toEqual(['Vantage noticed something in Payments: SW-1 looks stuck']);
    // While it is open, the same finding is not raised again.
    expect((await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [finding({ last: '2026-11-01' })])])).raised).toEqual([]);
    expect(String(await move(t.ctx, a, 'ADA-1', { to: 'dismissed' }, 'x1').catch((e: Error) => e.message))).toContain('needs a note');
    expect((await move(t.ctx, a, 'ADA-1', { to: 'dismissed', note: 'SW-1 waits on a vendor; we know.' }, 'x2')).line).toContain('ADA-1 moved open → dismissed');
    expect((await runDetectors(t.ctx, a.orgId, 'net', [fixed(() => [finding({ last: '2026-11-01' })])])).raised).toEqual([]);
    expect((await runDetectors(t.ctx, a.orgId, 'net', [fixed(() => [finding({ last: '2026-11-05' })])])).raised).toEqual(['ADA-2']);
  });


  test('what people correct Sprout on waits while the work its card became is open, and comes back when it goes on after the fix', async () => {
    const { t, a } = await seeded();
    const { db } = t.ctx;
    await db.query("insert into sprout_correction_groups (id, org_id, label) values ('long', $1, 'The answer is too long')", [a.orgId]);
    let n = 0;
    const correct = (at: string) => db.query('insert into sprout_corrections (conversation_id, turn, org_id, user_id, at, corrects, said, group_id) values ($1, $1, $2, $3, now() + $4::interval, true, $5, $6)', [`c${++n}`, a.orgId, a.userId, at, 'It wrote a page where one line was wanted.', 'long']);
    const raised = async () => (await runDetectors(t.ctx, a.orgId, 'net', [sproutCorrections])).raised;
    await correct('-2 days');
    expect(await raised()).toEqual([]);
    await correct('-1 day');
    expect(await raised()).toEqual(['ADA-1']);
    await put(t.ctx, a, { kind: 'SW', title: 'Sprout answers in as many words as were asked for' }, 'w1');
    await link(t.ctx, a, 'ADA-2', { rel: 'came-from', target: 'ADA-1' }, 'w2');
    // People go on correcting it while the fix is being built.
    await correct('1 second');
    await correct('1 second');
    expect(await raised()).toEqual([]);
    await db.query("update item_rows set state = 'done', class = 'done', state_since = now() - interval '1 second' where key = 'ADA-2'");
    await db.query("update item_rows set state_since = now() - interval '1 second' where key = 'ADA-1'");
    expect(await raised()).toEqual(['ADA-3']);
  });

  test('it ends in an act: an item that links came-from it, or what it links became, moves it to acted with both ends linked', async () => {
    const { t, a } = await seeded();
    await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [finding({ n: 1 }), { ...finding({ n: 2 }), subject: 'SW-2' }])]);
    await put(t.ctx, a, { kind: 'RSK', title: 'The vendor is late', labels: { likelihood: 3, impact: 3 } }, 'r1');
    expect((await link(t.ctx, a, 'ADA-3', { rel: 'came-from', target: 'ADA-1' }, 'l1')).line).toBe('ADA-3 came-from ADA-1; ADA-1 acted on');
    const one = await findItem(t.ctx, a, 'ADA-1');
    expect(one.item.state).toBe('acted');
    expect(one.item.links).toEqual([{ rel: 'became', target: (await findItem(t.ctx, a, 'ADA-3')).item.id }]);
    await put(t.ctx, a, { kind: 'SW', title: 'Chase the vendor' }, 's1');
    await link(t.ctx, a, 'ADA-2', { rel: 'became', target: 'ADA-4' }, 'l2');
    expect((await findItem(t.ctx, a, 'ADA-2')).item.state).toBe('acted');
    expect((await findItem(t.ctx, a, 'ADA-4')).item.links).toEqual([{ rel: 'came-from', target: (await findItem(t.ctx, a, 'ADA-2')).item.id }]);
    // Nobody moves one to acted by hand.
    await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [{ ...finding({ n: 3 }), subject: 'SW-3' }])]);
    expect(String(await move(t.ctx, a, 'ADA-5', { to: 'acted' }, 'm1').catch((e: Error) => e.message))).toContain('is for proof');
  });

  test("the program read lists a scope's open insights, the most severe first; an agent files one under a delegation", async () => {
    const { t, ada, a } = await seeded();
    await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [finding({ n: 1 }, 'low'), { ...finding({ n: 2 }, 'high'), subject: 'SW-2' }])]);
    const row = await createAgent(t.ctx.db, { orgId: a.orgId, userId: a.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' };
    await grantStanding(t.ctx, a, { agent: row.id, scope: 'payments', policy: ['file'], ends: nextYear });
    expect((await put(t.ctx, bot, { kind: 'INS', title: 'Three runs failed on the price cache work', labels: { severity: 'medium', subject: 'SW-9' }, body: 'Evidence: `SW-9#history`.' }, 'f1')).line).toContain('created ADA-3');
    expect((await findItem(t.ctx, a, 'ADA-3')).item.owner).toEqual({ kind: 'user', id: a.userId });
    const open = await openInsights(t.ctx, a, 'payments');
    expect(open.total).toBe(3);
    expect(open.rows.map((r) => [r.key, r.severity, r.detector])).toEqual([['ADA-2', 'high', 'test-detector'], ['ADA-3', 'medium', 'filed by hand'], ['ADA-1', 'low', 'test-detector']]);
  });

  test('the feed queues a run once for a burst, never a write; a finder an admin turns off closes its open card with their reason and raises nothing more', async () => {
    const { t, a, ada } = await seeded();
    const queued = async () => (await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'insights' and state = 'queued'"))[0]!.n;
    await settleModels(t.ctx);
    await t.ctx.db.query("delete from jobs where kind = 'insights'");
    await put(t.ctx, a, { kind: 'SW', title: 'Pay page' }, 's1');
    await put(t.ctx, a, { kind: 'SW', title: 'Receipts' }, 's2');
    expect(await queued()).toBe(0);
    await settleModels(t.ctx);
    expect(await queued()).toBe(1);
    const held: Detector = { id: 'ticket-hold', about: 'work waits on a ticket', detect: () => [finding({ last: '2026-11-01' })] };
    expect((await runDetectors(t.ctx, a.orgId, 'net', [held])).raised).toEqual(['ADA-3']);
    expect((await runDetectors(t.ctx, a.orgId, 'net', [held])).raised).toEqual([]);
    // An admin turns a finder off: its open card closes with their reason, and it raises nothing more.
    const off = await t.json('/api/v1/admin/finders/ticket-hold/off', { method: 'POST', headers: ada.headers, body: JSON.stringify({ why: 'Nobody acted on one' }) });
    expect(off.body).toMatchObject({ closed: 1 });
    expect((await findItem(t.ctx, a, 'ADA-3')).item.state).toBe('dismissed');
    expect((await finderScores(t.ctx.db, a.orgId, [held], {}))[0]!.off!.reason).toBe('Turned off by an admin: Vantage stopped looking for when work has waited on an outside ticket for over two weeks. Nobody acted on one. An admin turns it on again.');
    expect((await runDetectors(t.ctx, a.orgId, 'net', [held])).raised).toEqual([]);
    expect((await t.json('/api/v1/admin/finders/ticket-hold/off', { method: 'POST', headers: ada.headers })).status).toBe(404);
  });

  test("a full run dismisses what a retired detector left open, with why it was retired (VAN-3088)", async () => {
    const { t, a } = await seeded();
    const load: Detector = { id: 'owner-load', about: 'an owner holds far more open work than their measured throughput', detect: () => [{ ...finding({ open: 15 }), subject: `user:${a.userId}`, title: 'ada@example.com holds 16 open items' }] };
    expect((await runDetectors(t.ctx, a.orgId, 'event', [load])).raised).toEqual(['ADA-1']);
    // A run of some detectors leaves it; the full run ends it.
    await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => [])]);
    expect((await findItem(t.ctx, a, 'ADA-1')).item.state).toBe('open');
    await runDetectors(t.ctx, a.orgId, 'net');
    const ended = (await findItem(t.ctx, a, 'ADA-1')).item;
    expect(ended.state).toBe('dismissed');
    const note = (await t.ctx.db.query<{ note: string }>("select e.data ->> 'note' as note from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'moved'"))[0]!.note;
    expect(note).toContain('shown to them in their own work');
    expect((await openInsights(t.ctx, a, 'payments')).total).toBe(0);
  });

  test("a detector's first run folds into one group on my desk, and never crowds out a question that waits on me or the work I own", async () => {
    const { t, bob, a } = await seeded();
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Bob asks ada', owner: 'ada@example.com' }, 'p1');
    await hold(t.ctx, bob.principal, 'ADA-1', 'me', 'h1');
    await move(t.ctx, bob.principal, 'ADA-1', { to: 'doing' }, 'm1');
    await ask(t.ctx, bob.principal, 'ADA-1', 'Which cache?', 'q1', { header: 'A question', why: 'The work waits on it.', words: true });
    // More cards than the wait scan reads, all changed after the question.
    const many = Array.from({ length: 205 }, (_, i) => ({ ...finding({ n: i }), subject: `ADA-${i + 2}`, title: `ADA-${i + 2} looks stuck` }));
    expect((await runDetectors(t.ctx, a.orgId, 'event', [fixed(() => many)])).raised).toHaveLength(205);
    const m = await mine(t.ctx, a);
    expect(m.waiting.rows.map((r) => r.key)).toEqual(['ADA-1']);
    expect(m.owned.rows.map((r) => r.key)).toEqual(['ADA-1']);
    expect(m.waiting.insights.map((g) => [g.detector, g.total, g.first.key])).toEqual([['test-detector', 205, 'ADA-2']]);
  });
});
