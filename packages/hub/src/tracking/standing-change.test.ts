/** A delegation's terms per act (VAN-2010, VAN-5017): alone, ask first, or never; a change of terms is an event, and never holds even in a proposal. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { link, put } from './write.ts';
import { actStands, listsOf, POLICY_ACTS, rebuildStanding, standingByNumber } from './standing.ts';
import { changeStanding, grantStanding } from './standing-write.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const PROPS = 'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n';

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PROPS]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const bot: Principal = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp', background: { kind: 'delegation', ref: '1' } };
  return { ada, bob, bot, row };
});

async function seeded() {
  const t = await base();
  const { ada, bob, bot, row } = t.made;
  return { t, ada, bob, bot, agentId: row.id };
}

describe('a choice per act', () => {
  test('alone, ask first, and never map to the policy and never lists, and back', () => {
    const lists = listsOf({ file: 'alone', link: 'alone', close: 'never', rule: 'never', dates: 'ask' });
    expect(lists).toEqual({ policy: ['file', 'link'], never: ['close', 'rule'] });
    const stands = actStands(lists);
    expect(Object.keys(stands)).toEqual([...POLICY_ACTS]);
    expect([stands.file, stands.dates, stands.close, stands.status]).toEqual(['alone', 'ask', 'never', 'ask']);
    expect(listsOf(stands)).toEqual(lists);
  });

  test('a grant and a change carry never; a change is an event the row folds from, and only the grantor or steward makes it', async () => {
    const { t, ada, bob, agentId } = await seeded();
    expect((await refusal(grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], never: ['file'], ends: nextYear }))).message).toContain('an act is taken alone, asked first, or never');
    const s = await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file', 'link'], never: ['close'], ends: nextYear });
    expect(s).toMatchObject({ policy: ['file', 'link'], never: ['close'] });
    expect((await refusal(changeStanding(t.ctx, bob.principal, 1, { policy: ['file'] }))).status).toBe(403);
    const r = await changeStanding(t.ctx, ada.principal, 1, { policy: ['file'], never: ['link', 'close'], quiet: 10 });
    expect(r.changed).toBe(true);
    expect(await standingByNumber(t.ctx.db, ada.principal.orgId, 1)).toMatchObject({ policy: ['file'], never: ['link', 'close'], quietDays: 10, ends: nextYear });
    expect((await changeStanding(t.ctx, ada.principal, 1, { policy: ['file'], never: ['close', 'link'], quiet: 10 })).changed).toBe(false);
    const { folded, stored } = await rebuildStanding(t.ctx.db, s.id);
    expect(folded).toEqual(stored!);
    // Over HTTP, as the delegation editor sends it.
    const patched = await t.json('/api/v1/delegations/1', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ policy: ['file', 'link'], never: [] }) });
    expect(patched.body).toMatchObject({ policy: ['file', 'link'], never: [], changed: true });
  });

  test('never refuses the act, offers no proposal, and refuses a proposal that carries it', async () => {
    const { t, ada, bot, agentId } = await seeded();
    await grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], never: ['link', 'split'], ends: nextYear });
    expect((await put(t.ctx, ada.principal, { kind: 'SW', title: 'Settle the payouts' }, 'p1')).line).toContain('created ADA-1');
    expect((await put(t.ctx, ada.principal, { kind: 'SW', title: 'Read the ledger' }, 'p2')).line).toContain('created ADA-2');
    const refused = await refusal(link(t.ctx, bot, 'ADA-2', { rel: 'relates', target: 'ADA-1' }, 'l1'));
    expect(refused.message).toContain('says you never link items, not even in a proposal');
    expect(refused.message).not.toContain('you may propose it');
    const body = 'Why.\n\n```proposal\nreason: They belong together.\nchanges:\n  - { id: c1, do: link, item: ADA-2, rel: relates, target: ADA-1 }\n```\n';
    expect((await refusal(put(t.ctx, bot, { kind: 'PROP', title: 'Link the two', body }, 'p3'))).message).toContain('change c1: delegations/1 says you never link items, not even in a proposal');
  });
});
