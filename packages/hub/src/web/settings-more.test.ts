/** The organization's default preferences, the limits on agents' spend, and the Inbox badge against the Inbox it counts. */
import { describe, expect, test } from 'bun:test';
import { bootOf, settleModels, world, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { readLayered } from '../prefs/repo.ts';
import { reached } from '../tracking/budget.ts';

/** Writes through the hub's API, and throws on a refusal. */
const caller = (t: Pick<TestApp, 'json'>) => async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
  const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};

/** Ada, the hub's admin, with Grace an author in her space; Grace's question on ADA-1 waits on Ada, and Ada's agent may work ADA-2. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const grace = await t.bearer('grace');
  const call = caller(t);
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await call(ada.headers, 'POST', `/workspaces/${ws}/documents`, { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' });
  await call(ada.headers, 'POST', `/workspaces/${ws}/grants`, { role: 'author', subjectKind: 'user', subjectId: grace.principal.userId });
  await ask(t, ada.headers, grace.headers, 'Cache the prices', 'ADA-1');
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Ship it', owner: 'ada@example.com' });
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'till', client: 'claude-code', host: 'laptop' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'till on laptop', agentId: agent.id });
  return { ada: ada.headers, adaId: ada.principal.userId, org: ada.principal.orgId, grace: grace.headers, graceId: grace.principal.userId, agentId: agent.id, agentToken: plaintext };
});

/** Grace takes an item of Ada's to doing and asks Ada a question on it. */
async function ask(t: Pick<TestApp, 'json'>, ada: Record<string, string>, grace: Record<string, string>, title: string, key: string): Promise<void> {
  const call = caller(t);
  await call(ada, 'PUT', '/items', { kind: 'SW', title, owner: 'ada@example.com' });
  await call(grace, 'POST', `/items/${key}/hold`, { person: 'me' });
  await call(grace, 'POST', `/items/${key}/move`, { to: 'doing' });
  await call(grace, 'POST', `/items/${key}/move`, { ask: `Is ${title} done?`, header: 'A question', why: 'The work waits on it.', words: true });
}

describe('settings', () => {
  test("only an admin sets the organization's defaults; a person's own value wins, then the organization's, then the built-in one", async () => {
    const t = await shop();
    const { ada, grace, graceId } = t.made;
    expect((await t.json('/api/v1/admin/prefs', { method: 'PUT', headers: grace, body: JSON.stringify({ 'look.density': 'compact' }) })).status).toBe(403);
    expect((await t.json('/api/v1/admin/prefs', { method: 'PUT', headers: ada, body: JSON.stringify({ 'look.density': 'compact', 'dates.clock': '24' }) })).status).toBe(200);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: grace, body: JSON.stringify({ 'dates.clock': '12' }) });
    const l = await readLayered(t.ctx.db, graceId);
    expect([l.prefs['look.density'], l.sources['look.density'], l.prefs['dates.clock'], l.sources['dates.clock'], l.sources['names.show']]).toEqual(['compact', 'organization', '12', 'yours', 'default']);
    expect((await t.json('/api/v1/admin/prefs/look.density', { method: 'DELETE', headers: grace })).status).toBe(403);
    expect((await t.json('/api/v1/admin/prefs/look.density', { method: 'DELETE', headers: ada })).status).toBe(200);
    expect((await readLayered(t.ctx.db, graceId)).prefs['look.density']).toBe('comfortable');
  });

  test("a person's limit and the house's cap refuse an agent's next claim once its spend reaches them", async () => {
    const t = await shop();
    const { ada, adaId, org, agentId, agentToken } = t.made;
    const run = (n: string) => ({ authorization: `Bearer ${agentToken}`, 'x-vantage-run': n, 'idempotency-key': crypto.randomUUID() });
    await t.json('/api/v1/items/ADA-2/hold', { method: 'POST', headers: run('r1'), body: JSON.stringify({ claim: 60 }) });
    await t.json('/api/v1/items/ADA-2/release', { method: 'POST', headers: run('r1'), body: JSON.stringify({ run: { summary: 'Done.', proof: [], cost: { amount: 6, currency: 'USD' } } }) });
    expect((await t.json('/api/v1/admin/limits', { method: 'PUT', headers: t.made.grace, body: JSON.stringify({ house: { amount: 100, currency: 'USD' } }) })).status).toBe(403);
    expect((await t.json('/api/v1/admin/limits', { method: 'PUT', headers: ada, body: JSON.stringify({ people: [{ person: adaId, amount: 5, currency: 'USD' }] }) })).status).toBe(200);
    expect((await reached(t.ctx.db, org, { agentId, personId: adaId }))?.whose).toBe('person');
    const claim = await t.json('/api/v1/items/ADA-2/hold', { method: 'POST', headers: run('r2'), body: JSON.stringify({ claim: 60 }) });
    expect([claim.status >= 400, JSON.stringify(claim.body)]).toEqual([true, expect.stringContaining('limit an admin set')]);
    await t.json('/api/v1/admin/limits', { method: 'PUT', headers: ada, body: JSON.stringify({ people: [{ person: adaId, amount: null }], house: { amount: 3, currency: 'USD' } }) });
    expect((await reached(t.ctx.db, org, { agentId, personId: adaId }))?.whose).toBe('house');
  });

  test("the Inbox badge is the Inbox's own count, on every page, and moves with it once the worker folds a change", async () => {
    const t = await shop();
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };
    const boot = async (path: string) => bootOf(await (await t.app.request(path, { headers: browser })).text());
    const both = async (): Promise<[number, number]> => {
      const { page, frame } = await boot('/inbox');
      if (page.view.kind !== 'desk') throw new Error(`the Inbox drew ${page.view.kind}`);
      return [page.view.desk.counts.all, frame.shell.badges.inbox];
    };
    await settleModels(t.ctx);
    expect(await both()).toEqual([1, 1]);
    await ask(t, t.made.ada, t.made.grace, 'Warm the cache', 'ADA-3');
    await settleModels(t.ctx);
    expect(await both()).toEqual([2, 2]);
    expect((await boot('/library')).frame.shell.badges.inbox).toBe(2);
  });
});
