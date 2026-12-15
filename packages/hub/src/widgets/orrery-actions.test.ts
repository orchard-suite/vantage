/**
 * Orrery's self-service actions on a dashboard (VAN-5058 point 8): read for
 * the reader by name through the catalog's `for=`, never with the hub's
 * reach; a form the hub draws runs in place, any other opens in Orrery; a
 * run is asked in the reader's name, and only a person asks one here.
 */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, testApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { actionForm, pinnedAction, pinnedActions, runAction } from './orrery-actions.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
const LIST = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, title: `Action ${i}`, group: i < 5 ? 'Platform' : 'Stores', lastRun: i === 0 ? { id: 'run-9', state: 'succeeded', at: '2026-12-14T15:00:00Z' } : null }));
const RESTART = { id: 'restart', title: 'Restart a workload', description: 'Rolls every pod.', blueprint: 'workload', canRun: true, inputs: { reason: { type: 'text', title: 'Why', required: true }, notify: { type: 'boolean', title: 'Tell its owners', default: true }, by: { type: 'string', value: '{{ inputs.reason }}' } } };
const ACCESS = { id: 'access', title: 'Ask for repository access', canRun: true, inputs: { repository: { type: 'entity', blueprint: 'repository' } } };

async function seeded() {
  const net = fakeFetch([
    { match: '/v1/actions/restart/targets', json: { entities: [{ blueprint: 'workload', key: 'checkout-api', title: 'checkout-api' }], approval: [], total: 1 } },
    { match: '/v1/actions/restart/run', json: { id: 'run-12', state: 'succeeded', summary: 'Restarted checkout-api' } },
    { match: '/v1/actions/restart?', json: RESTART },
    { match: '/v1/actions/access?', json: ACCESS },
    { match: '/v1/actions?', json: { actions: [...LIST, { id: 'restart', title: 'Restart a workload', home: { id: 'program:beacon', title: 'Beacon' }, lastRun: null }] } },
  ]);
  const t = await testApp({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const ada = await t.bearer('ada');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  const browser = { 'x-forwarded-user': 'ada@example.com', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  return { t, ada, browser, calls: net.calls };
}

describe("Orrery's self-service actions on a dashboard", () => {
  test('the list shows the actions the reader may run, the first six at medium and every one at large, each with its section and last run', async () => {
    const { t, ada, calls } = await seeded();
    const m = await pinnedActions(t.ctx, ada.principal, 'm');
    expect('actions' in m && m.actions.length).toBe(6);
    expect(m).toMatchObject({ total: 9, href: 'https://orrery.example.com/actions' });
    expect('actions' in m && m.actions[0]).toEqual({ id: 'a0', title: 'Action 0', group: 'Platform', last: { state: 'succeeded', at: '2026-12-14T15:00:00Z', href: 'https://orrery.example.com/actions/runs/run-9' }, href: 'https://orrery.example.com/actions/a0' });
    const l = await pinnedActions(t.ctx, ada.principal, 'l');
    // An action with a home is listed under it, as Orrery's own page lists it.
    expect('actions' in l && l.actions.at(-1)).toMatchObject({ id: 'restart', group: 'Beacon' });
    expect(calls.every((c) => c.url === 'https://catalog.example.com/v1/actions?for=ada%40example.com' && c.headers['authorization'] === 'Bearer ask-123')).toBe(true);
    // One pinned action reads as the reader may run it now; one they may not says so in place.
    expect(await pinnedAction(t.ctx, ada.principal, 'a3')).toMatchObject({ id: 'a3', title: 'Action 3' });
    expect(await pinnedAction(t.ctx, ada.principal, 'gone')).toEqual({ missing: 'gone is not an action you may run in Orrery' });
    expect(((await t.json('/api/v1/dashboards/choices/action', { headers: ada.headers })).body as { choices: unknown[] }).choices[0]).toEqual({ id: 'a0', title: 'Action 0 (Platform)' });
    await t.ctx.db.close();
  });

  test("a form the hub draws comes with what it runs on; any other opens in Orrery", async () => {
    const { t, ada, calls } = await seeded();
    const restart = await actionForm(t.ctx, ada.principal, 'restart');
    expect(restart).toEqual({
      id: 'restart',
      title: 'Restart a workload',
      description: 'Rolls every pod.',
      // The input the catalog works out is never asked.
      fields: [
        { name: 'reason', label: 'Why', required: true, type: 'text' },
        { name: 'notify', label: 'Tell its owners', required: false, type: 'check', start: true },
      ],
      targets: [{ id: 'workload:checkout-api', title: 'checkout-api' }],
      approval: false,
      confirm: false,
      href: 'https://orrery.example.com/actions/restart',
    });
    expect(calls.map((c) => c.url)).toEqual(['https://catalog.example.com/v1/actions/restart?for=ada%40example.com', 'https://catalog.example.com/v1/actions/restart/targets?for=ada%40example.com&limit=50']);
    const access = await actionForm(t.ctx, ada.principal, 'access');
    expect(access.fields).toBeUndefined();
    expect(access.href).toBe('https://orrery.example.com/actions/access');
    await t.ctx.db.close();
  });

  test("a run is asked in the reader's name, on the thing they picked, and links to it in Orrery; an agent is refused", async () => {
    const { t, ada, browser, calls } = await seeded();
    const res = await t.json('/api/v1/orrery/actions/restart/run', { method: 'POST', headers: browser, body: JSON.stringify({ target: 'workload:checkout-api', inputs: { reason: 'It hangs', notify: false } }) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ run: 'run-12', state: 'succeeded', message: 'Restarted checkout-api', link: 'https://orrery.example.com/actions/runs/run-12' });
    const ran = calls.find((c) => c.method === 'POST')!;
    expect(ran.url).toBe('https://catalog.example.com/v1/actions/restart/run');
    expect(JSON.parse(ran.body!)).toEqual({ entity: { blueprint: 'workload', key: 'checkout-api' }, inputs: { reason: 'It hangs', notify: false }, for: 'ada@example.com' });
    const agent = await t.json('/api/v1/orrery/actions/restart/run', { method: 'POST', headers: ada.headers, body: JSON.stringify({ inputs: {} }) });
    expect(agent.status).toBe(403);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    // A run with nothing to run on names no entity.
    expect(await runAction(t.ctx, ada.principal, 'restart', { inputs: {} })).toMatchObject({ state: 'succeeded' });
    expect(JSON.parse(calls.filter((c) => c.method === 'POST')[1]!.body!)).toEqual({ inputs: {}, for: 'ada@example.com' });
    await t.ctx.db.close();
  });
});
