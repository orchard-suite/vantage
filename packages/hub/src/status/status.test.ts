/** Status editions (VAN-3031): the hub fills the facts from proof, an agent writes the words under a delegation that lists status, a write that changes a fact is refused, the owner publishes, the readers hear, and the next edition starts where it ended. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { claim, finish } from '../tracking/work.ts';
import { ask } from '../tracking/questions.ts';
import { hold, move, put } from '../tracking/write.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { read } from '../text/read.ts';
import { patch, write } from '../text/change.ts';
import { statusThing } from './write.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop risks\nkind: { prefix: RSK, name: Shop risks, base: risk }\nviews: []\n',
];
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const OPTS = { surface: 'mcp' as const };

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const a = ada.principal;
  const row = await createAgent(t.ctx.db, { orgId: a.orgId, userId: a.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const bot: Principal = { ...a, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  // What happened: one item shipped with a run's proof and cost, one started, one waits on a question, a risk raised, and a milestone with no date.
  await put(t.ctx, a, { kind: 'SW', title: 'Pay page' }, 's1');
  await move(t.ctx, a, 'ADA-1', { to: 'doing' }, 'g1');
  await claim(t.ctx, bot, 'ADA-1', undefined, 'c1');
  await finish(t.ctx, bot, 'ADA-1', { move: 'done', run: { summary: 'Built the pay page.', proof: ['commit abc1234'], cost: { amount: 1.25, currency: 'USD' } } }, 'f1');
  await put(t.ctx, a, { kind: 'SW', title: 'Receipts' }, 's2');
  await move(t.ctx, a, 'ADA-2', { to: 'doing' }, 'g2');
  await hold(t.ctx, a, 'ADA-2', undefined, 'h2');
  await ask(t.ctx, a, 'ADA-2', 'Email or PDF receipts?', 'q2', { header: 'A question', why: 'The work waits on it.', words: true });
  await put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 3, impact: 4 } }, 'r1');
  await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready' }, 'm1');
  return { t, a, bob, bot, agentId: row.id };
}

describe('status editions', () => {
  test("the hub fills the facts since the last edition, each with an id the words cite", async () => {
    const { t, a } = await seeded();
    const s = await statusThing(t.ctx, a, 'payments');
    expect(s.address).toBe('status/payments');
    expect(s.text).toContain('state: new');
    // Each item a fact names links once, at its first mention (VAN-0005).
    expect(s.text).toMatch(/- \[shipped:ADA-1\] \[ADA-1\]\(http:\/\/hub\.test\/w\/[^/]+\/work\/ADA-1\) Pay page shipped/);
    expect(s.text).toContain('proof: commit abc1234 (`ADA-1`)');
    expect(s.text).toMatch(/- \[started:ADA-2\] \[ADA-2\]\(http:\/\/hub\.test\/w\/[^/]+\/work\/ADA-2\) Receipts started/);
    expect(s.text).toContain('- [ask:ADA-2] ADA-2 Receipts waits for an answer: Email or PDF receipts? (`ADA-2#notes`)');
    expect(s.text).toMatch(/- \[risk:ADA-3\] \[ADA-3\]\([^)]+\/work\/ADA-3\) The card processor fails raised/);
    expect(s.text).toContain(', exposure 12');
    expect(s.text).toMatch(/- \[milestone:ADA-4\] \[ADA-4\]\([^)]+\/work\/ADA-4\) Checkout ready is at risk/);
    expect(s.text).toContain('- [spend:USD] Runs cost 1.25 USD across 1 run since');
  });

  test('an agent writes the words under a delegation that lists status; a write that changes a fact, or cites one the hub did not fill, is refused', async () => {
    const { t, a, bot, agentId } = await seeded();
    const read0 = (await statusThing(t.ctx, bot, 'payments')).text;
    const words = (w: string): string => read0.replace(/## Words\n\n[\s\S]*$/, `## Words\n\n${w}\n`);
    const refused = async (text: string, who = bot): Promise<string> => (await write(t.ctx, who, [{ address: 'status/payments', text }], undefined, OPTS))[0]!.message;
    expect(await refused(words('The pay page shipped [shipped:ADA-1].'))).toContain('under a standing delegation over the scope whose policy lists status');
    await grantStanding(t.ctx, a, { agent: agentId, scope: 'payments', policy: ['status'], ends: nextYear });
    expect(await refused(words('Receipts shipped too [shipped:ADA-2].'))).toContain('cite [shipped:ADA-2], which is not among the facts the hub filled');
    expect(await refused(words('Fine.').replace(') Pay page shipped', ') Pay page and receipts shipped'))).toContain("the facts are the hub's, filled from proof, and the words may not change them");
    expect(await refused(words('Fine.').replace(/- \[risk:ADA-3\][^\n]*\n/, ''))).toContain("the facts are the hub's");
    const r = (await write(t.ctx, bot, [{ address: 'status/payments', text: words('The pay page shipped [shipped:ADA-1]; receipts wait on a question [ask:ADA-2].') }], undefined, OPTS))[0]!;
    expect(r.status).toBe('created');
    expect(r.message).toContain('started status/payments@1');
    const draft = await read(t.ctx, a, ['status/payments']);
    expect(draft.text).toContain('state: draft');
    expect(draft.text).toContain('written_by: vantage on laptop-1 for ada@example.com');
    expect(draft.text).toContain('The pay page shipped [shipped:ADA-1]');
    // A write of the words alone keeps the hub's facts: a large edition is never sent back whole.
    const short = (await write(t.ctx, bot, [{ address: 'status/payments', text: '## Words\n\nThe pay page shipped [shipped:ADA-1].\n' }], undefined, OPTS))[0]!;
    expect(short.status).toBe('saved');
    const after = (await read(t.ctx, a, ['status/payments'])).text;
    expect(after).toContain('The pay page shipped [shipped:ADA-1].');
    expect(after).not.toContain('receipts wait on a question');
    expect(after).toContain('[risk:ADA-3]');
    // An agent never publishes.
    expect((await patch(t.ctx, bot, [{ address: 'status/payments', old: 'state: draft', new: 'state: published' }], OPTS))[0]!.message).toContain('publishing status/payments stays with its owner');
  });

  test('the owner edits the words and publishes; the readers hear of it; the edition is fixed; the next one starts where it ended', async () => {
    const { t, a, bob } = await seeded();
    // Bob watches the scope's status for himself; he may not add anyone else.
    const text = (await statusThing(t.ctx, bob.principal, 'payments')).text;
    expect((await write(t.ctx, bob.principal, [{ address: 'status/payments', text: text.replace('watchers: []', 'watchers:\n  - bob@example.com\n  - ada@example.com') }], undefined, OPTS))[0]!.message).toContain('you watch or stop watching status/payments for yourself');
    const first = await write(t.ctx, a, [{ address: 'status/payments', text: text.replace(/## Words\n\n[\s\S]*$/, '## Words\n\nA quiet week. [shipped:ADA-1]\n') }], undefined, OPTS);
    expect(first[0]!.status).toBe('created');
    const mine = (await statusThing(t.ctx, bob.principal, 'payments')).text;
    expect((await write(t.ctx, bob.principal, [{ address: 'status/payments', text: mine.replace('watchers: []', 'watchers:\n  - bob@example.com') }], undefined, OPTS))[0]!.message).toContain('saved who watches status/payments@1');
    const published = await patch(t.ctx, a, [{ address: 'status/payments', old: 'A quiet week.', new: 'A good week.' }, { address: 'status/payments', old: 'state: draft', new: 'state: published' }], OPTS);
    expect(published[0]!.message).toContain('published status/payments@1');
    const told = await t.ctx.db.query<{ user_id: string | null; title: string }>("select user_id, title from notifications where kind = 'status' order by user_id nulls first");
    expect(told.map((n) => [n.user_id === bob.principal.userId ? 'bob' : n.user_id === null ? 'workspace' : 'other', n.title])).toEqual([['workspace', 'Payments: status edition 1 is published'], ['bob', 'Payments: status edition 1 is published']]);
    const one = await read(t.ctx, a, ['status/payments@1']);
    expect(one.text).toContain('state: published');
    expect(one.text).toContain('A good week. [shipped:ADA-1]');
    expect((await write(t.ctx, a, [{ address: 'status/payments@1', text: 'x\n\n## Words\n\nchanged' }], undefined, OPTS))[0]!.message).toContain('published, and a published edition is fixed');
    // The next edition starts at the end of the last: what shipped before it is not a fact again.
    const next = await statusThing(t.ctx, a, 'payments');
    expect(next.text).toContain('edition: 2');
    expect(next.text).toContain('(edition 1)');
    expect(next.text).not.toContain('[shipped:ADA-1]');
    expect(next.text).toContain('[ask:ADA-2]');
    const page = (await pageModel(t, '/status/payments', (await t.bearer('ada')).headers, 'text')).view;
    expect(page.ref).toBe('status/payments');
    expect(page.editions[0]).toStartWith('status/payments@1 ');
  });
});
