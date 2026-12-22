/** Standing delegations (VAN-2010): who grants one, what its policy lets an agent do alone, the acts that stay with people, the queue it opens, and its record. */
import { describe, expect, test } from 'bun:test';
import { personCheck, world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { agent as agentDoor } from '../mcp/testing.ts';
import { history } from './read.ts';
import { findItem } from './access.ts';
import { queue } from './queue.ts';
import { hold, link, move, note, put } from './write.ts';
import { claim } from './work.ts';
import { actsOf, checkPolicy } from './gate.ts';
import { kindOf } from './kinds.ts';
import { parseDocumentText } from '@vantage/model';
import { rebuildStanding, standingByNumber, startersOf } from './standing.ts';
import { grantStanding, revokeStanding } from './standing-write.ts';
import { read } from '../text/read.ts';
import { patch, write } from '../text/change.ts';
import { ASK_YAML } from '../decisions/test-kit.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const PLAN = `title: Shop plan
kind: { prefix: PLAN, name: Shop plan, base: roadmap-item, parts: [PLAN] }
views: []
`;

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments'), scope('ledger', undefined, 'bob@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  // A delegation binds its agent's background runs (VAN-2020).
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  return { ada, bob, bot, row, ws, wsId };
});

async function seeded() {
  const t = await base();
  const { ada, bob, bot, row, ws, wsId } = t.made;
  return { t, ada, bob, ws, wsId, bot, agentId: row.id };
}

describe('standing delegations', () => {
  test("only the scope's steward grants, never an agent; the row is what its events fold to, and a revoke ends it at once", async () => {
    const { t, ada, bob, bot, agentId } = await seeded();
    expect((await refusal(grantStanding(t.ctx, bob.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear }))).message).toContain('only the steward of scope payments');
    expect((await refusal(grantStanding(t.ctx, bot, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear }))).message).toContain("is a person's act");
    expect((await refusal(grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['approve'], ends: nextYear }))).message).toContain('not an act a delegation lists');
    const s = await grantStanding(t.ctx, ada.principal, { agent: 'vantage on laptop-1', scope: 'payments', policy: ['file', 'link'], ends: nextYear });
    expect(s).toMatchObject({ number: 1, agentId, policy: ['file', 'link'], quietDays: 30 });
    await revokeStanding(t.ctx, bob.principal, 1).then(() => { throw new Error('not refused'); }, (e: HttpError) => expect(e.status).toBe(403));
    expect((await revokeStanding(t.ctx, ada.principal, 1)).changed).toBe(true);
    const { folded, stored } = await rebuildStanding(t.ctx.db, s.id);
    expect(folded).toEqual(stored!);
    expect(stored!.revokedAt).not.toBeNull();
  });

  test('the policy gate: a listed act passes and names the delegation, any other is refused with the way to propose, and the grantor hears of it', async () => {
    const { t, ada, bot, agentId } = await seeded();
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file', 'link'], ends: nextYear });
    expect((await put(t.ctx, ada.principal, { kind: 'SW', title: 'Settle the payouts' }, 'p1')).line).toContain('created ADA-1');
    expect((await put(t.ctx, ada.principal, { kind: 'SW', title: 'Read the ledger' }, 'p2')).line).toContain('created ADA-2');
    expect((await link(t.ctx, bot, 'ADA-2', { rel: 'relates', target: 'ADA-1' }, 'l1')).line).toBe('ADA-2 relates ADA-1');
    const refused = await refusal(note(t.ctx, bot, 'ADA-1', 'Halfway there.', 'n1'));
    expect(refused.status).toBe(403);
    expect(refused.message).toContain('the policy of delegations/1 from ada@example.com does not let you write a status update (an edition at status/<scope>, or a note) alone (it lists file, link); you may propose it');
    expect((await refusal(put(t.ctx, bot, { item: 'ADA-1', title: 'Settle every payout' }, 'p3'))).message).toContain('you may propose it');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.notes).toBe(0);
    const told = await t.ctx.db.query<{ title: string; body: string }>("select title, body from notifications where user_id = $1 and kind = 'refused' order by created_at", [ada.principal.userId]);
    // Two refusals in one run under one delegation tell the grantor once; another run tells them again.
    expect(told.length).toBe(1);
    expect(told[0]!.title).toBe('vantage on laptop-1 needs your OK on ADA-1');
    await refusal(note(t.ctx, { ...bot, run: 'run-2' }, 'ADA-1', 'Nearly there.', 'n3'));
    await refusal(note(t.ctx, { ...bot, run: 'run-2' }, 'ADA-2', 'Nearly there.', 'n4'));
    expect((await t.ctx.db.query("select id from notifications where user_id = $1 and kind = 'refused'", [ada.principal.userId])).length).toBe(2);
    const lines = (await history(t.ctx, await findItem(t.ctx, ada.principal, 'ADA-2'))).lines;
    expect(lines.some((l) => l.includes('vantage on laptop-1 for ada@example.com under delegations/1 from ada@example.com: linked relates'))).toBe(true);
    const under = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where under_delegation is not null and type in ('created', 'linked')");
    expect(under[0]!.n).toBe(1);
    // The person's own act is never judged by a policy.
    expect((await note(t.ctx, ada.principal, 'ADA-1', 'Halfway there.', 'n2')).line).toBe('noted on ADA-1');
  });

  test('the same agent in a session its person started acts as its person: no policy judges it, nothing names the delegation, and the queue offers only what was handed to it', async () => {
    const { t, ada, bot, agentId } = await seeded();
    const { background: _, ...person } = bot;
    const session: Principal = { ...person, run: 'chat-1' };
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Settle the payouts' }, 'p0');
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear });
    expect((await refusal(put(t.ctx, bot, { item: 'ADA-1', title: 'Settle every payout' }, 'p1'))).message).toContain('you may propose it');
    expect((await put(t.ctx, session, { item: 'ADA-1', title: 'Settle every payout' }, 'p2')).line).toContain('saved ADA-1');
    expect((await note(t.ctx, session, 'ADA-1', 'Halfway there.', 'n1')).line).toBe('noted on ADA-1');
    const under = await t.ctx.db.query<{ n: number }>('select count(*)::int as n from item_events where under_delegation is not null');
    expect(under[0]!.n).toBe(0);
    expect((await queue(t.ctx, bot)).cards.map((c) => c.key)).toEqual(['ADA-1']);
    expect((await queue(t.ctx, session)).total).toBe(0);
    expect((await t.ctx.db.query("select id from notifications where user_id = $1 and kind = 'refused'", [ada.principal.userId])).length).toBe(1);
  });

  test('a move for people, an approval, and accepting a decision stay with people under any policy', async () => {
    const { t, ada, bob, wsId, bot, agentId } = await seeded();
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file', 'split', 'link', 'order', 'dates', 'horizon', 'triage', 'risk', 'status', 'ask', 'delegate', 'close'], ends: nextYear });
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, (await t.ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [wsId]))[0]!.slug);
    // Bob asked for it and worked it; Ada's agent would approve it, and may not.
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Settle the payouts', owner: 'ada@example.com' }, 'p1');
    await hold(t.ctx, bob.principal, 'ADA-1', undefined, 'h1');
    await move(t.ctx, bob.principal, 'ADA-1', { to: 'doing' }, 'm1');
    await move(t.ctx, bob.principal, 'ADA-1', { to: 'review', note: 'Ready.' }, 'm2');
    expect((await refusal(move(t.ctx, bot, 'ADA-1', { to: 'done' }, 'm3'))).message).toContain('a background run never approves ADA-1');
    const def = kindOf(parseDocumentText(WORK.replace('views: []', 'views: []')).document!, undefined)!;
    // The approve is the check step, so the space's level, not the policy, says who makes it (VAN-3135, VAN-3152).
    expect(actsOf(def, undefined, { type: 'moved', from: 'review', to: 'done', class: 'done' }, { userId: 'x' })).toEqual(['work']);
    const slug = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where scope = 'checkout'"))[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${slug}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
    const text = '---\ntitle: Orders go through one API\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [person@example.com]\n---\n\n## Context\n\nTwo writers drift.\n\n## Decision\n\nOne API writes orders.\n\n## Consequences\n\n### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.\n\n## Alternatives considered\n\n### Shared database\n\nTwo writers drift.\n';
    const out = await write(t.ctx, bot, [{ address: 'SHOP', text }], undefined, { surface: 'mcp' });
    expect(out[0]!.message).toContain('stays with people: under delegations/1 an agent rules only where the ruling policy says agents: true and the delegation lists rule');
    expect((await write(t.ctx, bot, [{ address: 'SHOP', text: text.replace('status: accepted\n', `status: proposed\n${ASK_YAML}`) }], undefined, { surface: 'mcp' }))[0]!.status).toBe('created');
  });

  test("an agent under its owner's delegation sorts the owner's inbox whoever runs it, as a space job does, and only as the policy lets it (VAN-3071)", async () => {
    const { t, ada, bob, wsId } = await seeded();
    const AWORK = 'title: Shop flow\nkind: { prefix: SF, name: Shop flow, base: agentic-work }\nviews: []\n';
    const slug = (await t.ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [wsId]))[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AWORK }) })).status).toBe(201);
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
    // The agent runs as bob, as a job's agent runs as the admin who made its token; ada owns the items and grants the delegation.
    const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: bob.principal.userId, name: 'triage', client: 'triage', host: 'runtime' });
    const job: Principal = { ...bob.principal, agent: { id: row.id, label: 'triage' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
    await t.bearer('cy');
    await put(t.ctx, ada.principal, { kind: 'SF', title: 'Settle the payouts', owner: 'ada@example.com' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SF', title: 'Read the ledger', owner: 'cy@example.com' }, 'p2');
    // Work the team files never waits in the inbox (VAN-3214); one its owner declined and restored does.
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'declined', note: 'Not this quarter.' }, 'd1');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'triage', note: 'The quarter opened up.' }, 'd2');
    expect((await refusal(move(t.ctx, job, 'ADA-1', { to: 'shaping' }, 'm0'))).message).toContain('accept is for owner');
    await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['link'], ends: nextYear });
    expect((await refusal(move(t.ctx, job, 'ADA-1', { to: 'shaping' }, 'm1'))).message).toContain('does not let you triage');
    await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['triage'], ends: nextYear });
    expect((await move(t.ctx, job, 'ADA-1', { to: 'shaping' }, 'm2')).line).toContain('ADA-1 moved triage → shaping');
    // The plan is approved by the agent its owner handed the work, under the standing delegation (VAN-3135).
    await put(t.ctx, ada.principal, { item: 'ADA-1', labels: { size: 'small' }, body: '## Done when\n\n- The payouts settle.\n' }, 'p3');
    expect((await move(t.ctx, job, 'ADA-1', { to: 'ready' }, 'm3')).line).toContain('ADA-1 moved shaping → ready');
    // Ada's delegation gives the agent nothing of an item another person owns.
    expect((await refusal(move(t.ctx, job, 'ADA-2', { to: 'ready' }, 'm4'))).message).toContain('approve is for owner');
  });

  test('close only an item with no proof and no change for the stated time', () => {
    const def = kindOf(parseDocumentText(WORK).document!)!;
    const old = { updatedAt: '2026-01-01T00:00:00.000Z', links: [], key: 'ADA-1', holders: [] } as never;
    const s = { number: 2, policy: ['close'] as const, quietDays: 30 };
    const acts = actsOf(def, old, { type: 'moved', from: 'open', to: 'dropped', class: 'parked' }, { userId: 'x' });
    expect(acts).toEqual(['close']);
    expect(checkPolicy(acts, s, 'ada@example.com', old, Date.parse('2026-03-01')).ok).toBe(true);
    const fresh = checkPolicy(acts, s, 'ada@example.com', old, Date.parse('2026-01-10'));
    expect(!fresh.ok && fresh.why).toContain('no change for 30 days, and ADA-1 changed on 2026-01-01');
    // A holder finishing its own work is work, not a close.
    expect(actsOf(def, { ...(old as object), holders: ['x'] } as never, { type: 'moved', from: 'doing', to: 'done', class: 'done' }, { userId: 'x' })).toEqual(['work']);
  });

  test('the queue offers every open item in a delegated scope, and those of a delegated kind, though none was delegated one by one', async () => {
    const { t, ada, bot, agentId } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Settle the payouts' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Elsewhere', scope: 'ledger' }, 'p2');
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Faster checkout', scope: 'ledger' }, 'p3');
    expect((await queue(t.ctx, bot)).total).toBe(0);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['status'], ends: nextYear });
    expect((await queue(t.ctx, bot)).cards.map((c) => c.key)).toEqual(['ADA-1']);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, kind: 'PLAN', policy: ['order'], ends: nextYear });
    expect((await queue(t.ctx, bot)).cards.map((c) => c.key).sort()).toEqual(['ADA-1', 'ADA-3']);
    expect((await claim(t.ctx, bot, 'ADA-1', undefined, 'c1')).line).toContain('is claimed by you');
    await revokeStanding(t.ctx, ada.principal, 1);
    await revokeStanding(t.ctx, ada.principal, 2);
    expect((await queue(t.ctx, { ...bot, run: 'another' })).total).toBe(0);
  });

  test('a person lists, grants, reads, and revokes delegations through the text verbs, and reads what was done under one', async () => {
    const { t, ada, wsId, agentId } = await seeded();
    void wsId;
    const hub = await agentDoor(t, ada.headers);
    const granted = await write(t.ctx, ada.principal, [{ address: 'delegations', text: `---\nagent: ${agentId}\nscope: payments\npolicy: [file, order]\nends: ${nextYear}\n---\n\nRun the payments roadmap.\n` }], undefined, { surface: 'mcp' });
    expect(granted[0]).toMatchObject({ address: 'delegations/1', status: 'created' });
    expect((await read(t.ctx, ada.principal, ['delegations'])).text).toContain(`delegations/1  in force  vantage on laptop-1 for ada@example.com  scope: payments  policy file, order  ends ${nextYear}  from ada@example.com`);
    const one = (await read(t.ctx, ada.principal, ['delegations/1'])).text;
    expect(one).toContain('state: granted');
    expect(one).toContain('Run the payments roadmap.');
    expect((await patch(t.ctx, ada.principal, [{ address: 'delegations/1', old: 'policy: [file, order]', new: 'policy: [file, order, close]' }], { surface: 'mcp' }))[0]!.message).toContain('stays as granted');
    expect((await patch(t.ctx, ada.principal, [{ address: 'delegations/1', old: 'state: granted', new: 'state: revoked' }], { surface: 'mcp' }))[0]!.message).toContain('revoked delegations/1');
    expect((await standingByNumber(t.ctx.db, ada.principal.orgId, 1))!.revokedAt).not.toBeNull();
    expect((await read(t.ctx, ada.principal, ['delegations/1#acts'])).text).toContain('nothing done under delegations/1');
    void hub;
  });

  test('the agent that starts on a kind handed to agents is the one a delegation over its scope or a scope above gives it; none, and nobody starts (VAN-5043)', async () => {
    const { t, ada, wsId, agentId } = await seeded();
    const kinds = await t.ctx.db.query<{ id: string; workspace_id: string }>('select id, workspace_id from item_kinds where workspace_id = $1', [wsId]);
    expect((await startersOf(t.ctx.db, ada.principal.orgId, kinds)).size).toBe(0);
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear });
    const starts = await startersOf(t.ctx.db, ada.principal.orgId, kinds);
    expect([...starts.values()]).toEqual(kinds.map(() => agentId));
    await revokeStanding(t.ctx, ada.principal, 1);
    expect((await startersOf(t.ctx.db, ada.principal.orgId, kinds)).size).toBe(0);
  });
});
