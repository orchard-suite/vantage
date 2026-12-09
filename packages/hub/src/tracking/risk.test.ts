/** Risks and requests (VAN-3029): exposure worked out and sorted by, threatens and became links, a front door anyone files through, and triage, by a person or by an agent under a delegation that lists it. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { get } from './read.ts';
import { link, move, put } from './write.ts';
import { align } from './align.ts';
import { ask } from './questions.ts';
import { grantStanding, revokeStanding } from './standing-write.ts';
import { openRisks, untriagedRequests } from './risk.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';

const KINDS = [
  'title: Shop risks\nkind: { prefix: RSK, name: Shop risks, base: risk }\nviews: []\n',
  'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];
// A kind may build on a kind built on a shipped risk, in a space of its own: a space keeps one risk kind (VAN-3103).
const VENDOR_RISKS = 'title: Vendor risks\nkind: { prefix: VRSK, name: Vendor risks, base: RSK, labels: [{ name: vendor, type: text }] }\nviews: []\n';

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const carol = await t.bearer('carol');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const vendors = (await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify({ name: 'Vendors' }) })).body as { slug: string };
  expect((await t.json(`/api/v1/workspaces/${vendors.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: VENDOR_RISKS }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments'), scope('ledger')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  return { t, ada, carol, ws, bot, agentId: row.id };
}

describe('risks', () => {
  test('exposure is likelihood times impact, shown on the card and the row; each is 1 to 5', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    expect((await refusal(put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 6, impact: 2 } }, 'r0'))).message).toContain('label likelihood is a number from 1 to 5');
    await put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 3, impact: 4, trigger: '2026-12-01' }, body: 'Keep a second processor warm.' }, 'r1');
    const [c] = await get(t.ctx, a, ['ADA-1']);
    expect(c && 'card' in c && c.card.exposure).toBe('12 (likelihood 3 × impact 4)');
    const rows = await outline(t.ctx, a, parseAddress('RSK'));
    expect(rows).toContain('[ADA-1 (The card processor fails)](http://hub.test/w/ada/work/ADA-1)  open');
    expect(rows).toContain('exposure 12');
  });

  test('a risk threatens items and milestones, and a realized one links to what it became', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 2, impact: 5 } }, 'r1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout' }, 'p1');
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: '2026-12-15' } }, 'm1');
    expect((await link(t.ctx, a, 'ADA-1', { rel: 'threatens', target: 'ADA-2' }, 'l1')).line).toBe('ADA-1 threatens ADA-2');
    expect((await link(t.ctx, a, 'ADA-1', { rel: 'threatens', target: 'ADA-3' }, 'l2')).line).toBe('ADA-1 threatens ADA-3');
    expect((await refusal(link(t.ctx, a, 'ADA-2', { rel: 'threatens', target: 'ADA-3' }, 'l3'))).message).toContain('ADA-2 is not a risk');
    expect((await refusal(move(t.ctx, a, 'ADA-1', { to: 'realized' }, 'z1'))).message).toContain('needs a became link first');
    await link(t.ctx, a, 'ADA-1', { rel: 'became', target: 'incident:INC-42' }, 'l4');
    expect((await move(t.ctx, a, 'ADA-1', { to: 'realized' }, 'z2')).line).toContain('ADA-1 moved open → realized');
  });

  test("the program read lists a scope's open risks, the most exposed first, and its requests nobody triaged", async () => {
    const { t, ada, carol } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'RSK', title: 'Low', labels: { likelihood: 1, impact: 2 } }, 'r1');
    await put(t.ctx, a, { kind: 'VRSK', title: 'High', labels: { likelihood: 4, impact: 5, vendor: 'Acme' }, scope: 'checkout' }, 'r2');
    await put(t.ctx, a, { kind: 'RSK', title: 'Unsized' }, 'r3');
    await put(t.ctx, a, { kind: 'RSK', title: 'Elsewhere', labels: { likelihood: 5, impact: 5 }, scope: 'ledger' }, 'r4');
    await put(t.ctx, a, { kind: 'RSK', title: 'Gone', labels: { likelihood: 5, impact: 4 } }, 'r5');
    await move(t.ctx, a, 'ADA-4', { to: 'closed', note: 'The vendor left.' }, 'm1');
    const risks = await openRisks(t.ctx, a, 'payments');
    expect(risks.rows.map((r) => [r.key, r.exposure ?? null])).toEqual([['VRSK-1', 20], ['ADA-1', 2], ['ADA-2', null]]);
    for (const [i, title] of ['Export the ledger', 'A refund button', 'Old ask'].entries()) await put(t.ctx, carol.principal, { kind: 'REQ', title }, `q${i}`);
    await put(t.ctx, a, { item: 'ADA-7', owner: 'me', scope: 'payments', labels: { size: 'small' } }, 'q3');
    // Its asker is outside the team, so it is weighed before it is accepted (VAN-3148).
    await align(t.ctx, a, 'ADA-7', { verdict: 'fits', brief: 'The shop solves this problem.' }, 'q4a');
    await move(t.ctx, a, 'ADA-7', { to: 'accepted', note: 'It fits.' }, 'q4');
    await ask(t.ctx, a, 'ADA-6', 'Which orders?', 'q5', { header: 'A question', why: 'The work waits on it.', words: true });
    expect((await untriagedRequests(t.ctx, a, 'payments')).rows.map((r) => [r.key, r.state])).toEqual([['ADA-5', 'new'], ['ADA-6', 'new']]);
  });
});

describe('requests', () => {
  test('anyone in the organization files one with a title and a body, from the front door too; triage sets the rest', async () => {
    const { t, carol, ws } = await seeded();
    expect((await put(t.ctx, carol.principal, { kind: 'REQ', title: 'Export the ledger', body: 'Finance needs it monthly.' }, 'q1')).line).toContain('created ADA-1');
    expect((await refusal(put(t.ctx, carol.principal, { kind: 'REQ', title: 'Big', labels: { size: 'large' } }, 'q2'))).message).toContain('its labels are set in triage');
    expect((await refusal(put(t.ctx, carol.principal, { kind: 'SW', title: 'Not a request' }, 'q3'))).message).toContain('needs the author role');
    expect((await findItem(t.ctx, carol.principal, 'ADA-1')).item.askerId).toBe(carol.principal.userId);
    const page = (await pageModel(t, '/request/REQ', carol.headers, 'request')).view;
    expect([page.asks.name, page.workspace]).toEqual(['Shop requests', ws.slug]);
    expect((await t.app.request('/request/SW', { headers: carol.headers })).status).toBe(404);
    // The front door by the space's name opens its one request kind (VAN-3103).
    expect((await pageModel(t, `/request/${ws.slug}`, carol.headers, 'request')).view.asks).toMatchObject({ name: 'Shop requests' });
    expect((await t.app.request('/request/vendors', { headers: carol.headers })).status).toBe(404);
  });

  test('a space keeps one kind for each front door and inbox; a second is refused, naming the one it has', async () => {
    const { t, ada, ws } = await seeded();
    const post = (yaml: string) => t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) });
    const second = await post('title: Shop asks\nkind: { prefix: ASK, name: Shop asks, base: request }\nviews: []\n');
    expect(second.status).toBe(400);
    expect(JSON.stringify(second.body)).toContain('this space already has a request kind, ada/shop-requests (Shop requests)');
    // Through a base chain too: a kind built on RSK is a risk kind.
    expect((await post(VENDOR_RISKS.replace('VRSK', 'VRS2'))).status).toBe(400);
    // Work kinds stay as many as a space needs.
    expect((await post('title: Shop chores\nkind: { prefix: CHORE, name: Shop chores, base: work-item }\nviews: []\n')).status).toBe(201);
  });

  test('with no triage agent in the space, an agent under a delegation whose policy lists triage sets its scope, owner, and size, or marks what it duplicates, as an edit (VAN-3134)', async () => {
    const { t, ada, carol, bot, agentId } = await seeded();
    for (const [i, title] of ['Export the ledger', 'Ledger export, monthly', 'A refund button'].entries()) await put(t.ctx, carol.principal, { kind: 'REQ', title }, `q${i}`);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear });
    expect((await refusal(put(t.ctx, bot, { item: 'ADA-1', labels: { size: 'small' } }, 'x1'))).message).toContain('does not let you triage a request or an item in an inbox alone');
    await revokeStanding(t.ctx, ada.principal, 1);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['triage', 'ask'], ends: nextYear });
    expect((await refusal(move(t.ctx, bot, 'ADA-1', { to: 'triaged' }, 't0'))).message).toContain('the lifecycle draws no move from new to triaged');
    expect((await put(t.ctx, bot, { item: 'ADA-1', owner: 'me', scope: 'checkout', labels: { size: 'medium' } }, 't1')).line).toBe('saved ADA-1 (labels, scope)');
    await link(t.ctx, bot, 'ADA-2', { rel: 'duplicates', target: 'ADA-1' }, 't3');
    expect((await move(t.ctx, bot, 'ADA-2', { to: 'duplicate' }, 't4')).line).toContain('new → duplicate');
    // Unclear, it asks the asker, who hears the question.
    await ask(t.ctx, bot, 'ADA-3', 'Refund to the card or to store credit?', 't5', { header: 'A question', why: 'The work waits on it.', words: true });
    const told = await t.ctx.db.query<{ kind: string }>("select kind from notifications where user_id = $1 and kind = 'question'", [carol.principal.userId]);
    expect(told.length).toBe(1);
    // Its asker is outside the team, so accepting waits for an alignment, which the agent writes (VAN-3148).
    expect((await refusal(move(t.ctx, bot, 'ADA-1', { to: 'accepted', note: 'Planned.' }, 't6a'))).message).toContain('accept needs an alignment first');
    await align(t.ctx, bot, 'ADA-1', { verdict: 'fits', brief: 'The shop solves a monthly ledger export.' }, 't6b');
    // Accepting it into a roadmap is filing, which this policy does not list; the work it became links came-from it.
    expect((await refusal(move(t.ctx, bot, 'ADA-1', { to: 'accepted', note: 'Planned.' }, 't6'))).message).toContain('does not let you file an item alone');
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Monthly ledger export' }, 'p1');
    await link(t.ctx, ada.principal, 'ADA-4', { rel: 'came-from', target: 'ADA-1' }, 'p2');
    expect((await move(t.ctx, ada.principal, 'ADA-1', { to: 'accepted', note: 'ADA-4.' }, 'p3')).line).toContain('new → accepted');
    const under = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events e join items i on i.id = e.item_id where i.key like 'ADA-%' and e.under_delegation is not null");
    expect(under[0]!.n).toBeGreaterThanOrEqual(5);
  });
});
