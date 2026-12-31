/** Risks and requests (VAN-3029): exposure worked out and sorted by, threatens and became links, a front door anyone files through, and triage, by a person or by an agent under a delegation that lists it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, findReadable } from './access.ts';
import { get } from './read.ts';
import { hold, link, move, put } from './write.ts';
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

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const carol = await t.bearer('carol');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/code`, { method: 'PUT', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify({ code: 'SHOP' }) })).status).toBe(200);
  const vendors = (await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify({ name: 'Vendors' }) })).body as { slug: string };
  expect((await t.json(`/api/v1/workspaces/${vendors.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: VENDOR_RISKS }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments'), scope('ledger')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  return { ada, carol, ws, bot, agentId: row.id };
});

async function seeded() {
  const t = await shop();
  return { t, ...t.made };
}

describe('risks', () => {
  test('exposure is likelihood times impact, shown on the card and the row; each is 1 to 5', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    expect((await refusal(put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 6, impact: 2 } }, 'r0'))).message).toContain('label likelihood is a number from 1 to 5');
    await put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 3, impact: 4, trigger: '2026-12-01' }, body: 'Keep a second processor warm.' }, 'r1');
    const [c] = await get(t.ctx, a, ['SHOP-1']);
    expect(c && 'card' in c && c.card.exposure).toStartWith('12 ');
    expect(await outline(t.ctx, a, parseAddress('RSK'))).toContain('exposure 12');
  });

  test('a risk threatens items and milestones, and a realized one links to what it became', async () => {
    const { t, ada } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'RSK', title: 'The card processor fails', labels: { likelihood: 2, impact: 5 } }, 'r1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout' }, 'p1');
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: '2026-12-15' } }, 'm1');
    await link(t.ctx, a, 'SHOP-1', { rel: 'threatens', target: 'SHOP-2' }, 'l1');
    await link(t.ctx, a, 'SHOP-1', { rel: 'threatens', target: 'SHOP-3' }, 'l2');
    expect((await refusal(link(t.ctx, a, 'SHOP-2', { rel: 'threatens', target: 'SHOP-3' }, 'l3'))).message).toContain('SHOP-2 is not a risk');
    expect((await refusal(move(t.ctx, a, 'SHOP-1', { to: 'realized' }, 'z1'))).message).toContain('needs a became link first');
    await link(t.ctx, a, 'SHOP-1', { rel: 'became', target: 'incident:INC-42' }, 'l4');
    await move(t.ctx, a, 'SHOP-1', { to: 'realized' }, 'z2');
    expect((await findItem(t.ctx, a, 'SHOP-1')).item.state).toBe('realized');
  });

  test("the program read lists a scope's open risks, the most exposed first, and its requests nobody triaged", async () => {
    const { t, ada, carol } = await seeded();
    const a = ada.principal;
    await put(t.ctx, a, { kind: 'RSK', title: 'Low', labels: { likelihood: 1, impact: 2 } }, 'r1');
    await put(t.ctx, a, { kind: 'VRSK', title: 'High', labels: { likelihood: 4, impact: 5, vendor: 'Acme' }, scope: 'checkout' }, 'r2');
    await put(t.ctx, a, { kind: 'RSK', title: 'Unsized' }, 'r3');
    await put(t.ctx, a, { kind: 'RSK', title: 'Elsewhere', labels: { likelihood: 5, impact: 5 }, scope: 'ledger' }, 'r4');
    await put(t.ctx, a, { kind: 'RSK', title: 'Gone', labels: { likelihood: 5, impact: 4 } }, 'r5');
    await move(t.ctx, a, 'SHOP-4', { to: 'closed', note: 'The vendor left.' }, 'm1');
    const risks = await openRisks(t.ctx, a, 'payments');
    expect(risks.rows.map((r) => [r.key, r.exposure ?? null])).toEqual([['VRSK-1', 20], ['SHOP-1', 2], ['SHOP-2', null]]);
    for (const [i, title] of ['Export the ledger', 'A refund button', 'Old ask'].entries()) await put(t.ctx, carol.principal, { kind: 'REQ', title }, `q${i}`);
    await put(t.ctx, a, { item: 'SHOP-7', owner: 'me', scope: 'payments', labels: { size: 'small' } }, 'q3');
    // Its asker is outside the team, so it is weighed before it is accepted (VAN-3148).
    await align(t.ctx, a, 'SHOP-7', { verdict: 'fits', brief: 'The shop solves this problem.' }, 'q4a');
    // Accepting it names the work it became (VAN-3155).
    await put(t.ctx, a, { kind: 'PLAN', title: 'Export the ledger monthly' }, 'q4b');
    await link(t.ctx, a, 'SHOP-8', { rel: 'came-from', target: 'SHOP-7' }, 'q4c');
    await move(t.ctx, a, 'SHOP-7', { to: 'accepted', note: 'It fits.' }, 'q4');
    await ask(t.ctx, a, 'SHOP-6', 'Which orders?', 'q5', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    expect((await untriagedRequests(t.ctx, a, 'payments')).rows.map((r) => [r.key, r.state])).toEqual([['SHOP-5', 'new'], ['SHOP-6', 'new']]);
  });
});

describe('requests', () => {
  test('anyone in the organization files one with a title and a body, never its size, and nothing else in the space; triage sets the rest', async () => {
    const { t, carol } = await seeded();
    await put(t.ctx, carol.principal, { kind: 'REQ', title: 'Export the ledger', body: 'Finance needs it monthly.' }, 'q1');
    expect((await refusal(put(t.ctx, carol.principal, { kind: 'REQ', title: 'Big', labels: { size: 'large' } }, 'q2'))).message).toContain('its label size is set in triage');
    expect((await refusal(put(t.ctx, carol.principal, { kind: 'SW', title: 'Not a request' }, 'q3'))).message).toContain('needs the author role');
    expect((await findReadable(t.ctx, carol.principal, 'SHOP-1')).item.askerId).toBe(carol.principal.userId);
  });

  test('a space keeps one kind for each front door and inbox; a second is refused, naming the one it has', async () => {
    const { t, ada, ws } = await seeded();
    const post = (yaml: string) => t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) });
    const second = await post('title: Shop asks\nkind: { prefix: ASK, name: Shop asks, base: request }\nviews: []\n');
    expect(second.status).toBe(400);
    expect(JSON.stringify(second.body)).toContain('shop/shop-requests');
    // Through a base chain too: a kind built on RSK is a risk kind.
    expect((await post(VENDOR_RISKS.replace('VRSK', 'VRS2'))).status).toBe(400);
    // Work kinds stay as many as a space needs.
    expect((await post('title: Shop chores\nkind: { prefix: CHORE, name: Shop chores, base: work-item }\nviews: []\n')).status).toBe(201);
  });

  test('with no triage agent in the space, an agent under a delegation whose policy lists triage sets its scope, owner, and size, or marks what it duplicates, as an edit (VAN-3134)', async () => {
    const { t, ada, carol, bot, agentId } = await seeded();
    for (const [i, title] of ['Export the ledger', 'Ledger export, monthly', 'A refund button'].entries()) await put(t.ctx, carol.principal, { kind: 'REQ', title }, `q${i}`);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear });
    expect((await refusal(put(t.ctx, bot, { item: 'SHOP-1', labels: { size: 'small' } }, 'x1'))).message).toContain('does not let you triage a request or an item in an inbox alone');
    await revokeStanding(t.ctx, ada.principal, 1);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['triage', 'ask'], ends: nextYear });
    await put(t.ctx, bot, { item: 'SHOP-1', owner: 'me', scope: 'checkout', labels: { size: 'medium' } }, 't1');
    await link(t.ctx, bot, 'SHOP-2', { rel: 'duplicates', target: 'SHOP-1' }, 't3');
    await move(t.ctx, bot, 'SHOP-2', { to: 'duplicate' }, 't4');
    // Unclear, it asks the asker, who hears the question.
    await ask(t.ctx, bot, 'SHOP-3', 'Refund to the card or to store credit?', 't5', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    const told = await t.ctx.db.query<{ kind: string }>("select kind from notifications where user_id = $1 and kind = 'request' and title like '%asks you on SHOP-3%'", [carol.principal.userId]);
    expect(told.length).toBe(1);
    // Its asker is outside the team, so accepting waits for an alignment, which the agent writes (VAN-3148).
    expect((await refusal(move(t.ctx, bot, 'SHOP-1', { to: 'accepted', note: 'Planned.' }, 't6a'))).message).toContain('and an alignment first (VAN-3148)');
    await align(t.ctx, bot, 'SHOP-1', { verdict: 'fits', brief: 'The shop solves a monthly ledger export.' }, 't6b');
    // Accepting it into a roadmap is filing, which this policy does not list; the work it became links came-from it.
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Monthly ledger export' }, 'p1');
    await link(t.ctx, ada.principal, 'SHOP-4', { rel: 'came-from', target: 'SHOP-1' }, 'p2');
    expect((await refusal(move(t.ctx, bot, 'SHOP-1', { to: 'accepted', note: 'Planned.' }, 't6'))).message).toContain('does not let you file an item alone');
    await move(t.ctx, ada.principal, 'SHOP-1', { to: 'accepted', note: 'SHOP-4.' }, 'p3');
    expect((await findItem(t.ctx, ada.principal, 'SHOP-1')).item.state).toBe('accepted');
    const under = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events e join items i on i.id = e.item_id where i.key like 'SHOP-%' and e.under_delegation is not null");
    expect(under[0]!.n).toBeGreaterThanOrEqual(5);
  });

  test('requests that join one piece of work read its stage, the work names everyone who asked, and each resolves when it ships (VAN-3211)', async () => {
    const { t, ada, carol } = await seeded();
    const a = ada.principal;
    const theirs = (await put(t.ctx, carol.principal, { kind: 'REQ', title: 'Labels print the old address' }, 'j1')).key;
    const mine = (await put(t.ctx, a, { kind: 'REQ', title: 'Wrong address on reprints' }, 'j2')).key;
    const work = (await put(t.ctx, a, { kind: 'SW', title: 'Labels print the new address' }, 'j3')).key;
    await align(t.ctx, a, theirs, { verdict: 'fits', brief: 'The shop prints its own labels.' }, 'j4');
    for (const r of [theirs, mine]) {
      await link(t.ctx, a, r, { rel: 'proof', target: work }, `j5-${r}`);
      await move(t.ctx, a, r, { to: 'accepted', note: `${work}.` }, `j6-${r}`);
    }
    const card = async (key: string) => {
      const [c] = await get(t.ctx, a, [key]);
      return c && 'card' in c ? c.card : undefined;
    };
    expect((await card(theirs))?.stateText).toBe('Backlog');
    expect((await card(work))?.askedBy?.who).toHaveLength(2);
    await hold(t.ctx, a, work, 'me', 'j7');
    await move(t.ctx, a, work, { to: 'doing' }, 'j8');
    expect([(await card(theirs))?.stateText, (await card(mine))?.stateText]).toEqual(['Building', 'Building']);
    await move(t.ctx, a, work, { to: 'done' }, 'j9');
    for (const r of [theirs, mine]) expect((await findItem(t.ctx, a, r)).item.state).toBe('resolved');
  });
});
