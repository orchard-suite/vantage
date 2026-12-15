/**
 * Orrery's self-service actions on a dashboard (VAN-5058 point 8): read for
 * the reader by name through the catalog's `for=`, never with the hub's
 * reach; a form the hub draws runs in place, any other opens in Orrery; a
 * run is asked in the reader's name, and only a person asks one here.
 */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, world } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { actionForm, pinnedActions, runAction } from './orrery-actions.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
const LIST = Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, title: `Action ${i}`, group: i < 5 ? 'Platform' : 'Stores', lastRun: i === 0 ? { id: 'run-9', state: 'succeeded', at: '2026-12-14T15:00:00Z' } : null }));
const RESTART = { id: 'restart', title: 'Restart a workload', description: 'Rolls every pod.', blueprint: 'workload', canRun: true, inputs: { reason: { type: 'text', title: 'Why', required: true }, notify: { type: 'boolean', title: 'Tell its owners', default: true }, by: { type: 'string', value: '{{ inputs.reason }}' } } };
const ACCESS = { id: 'access', title: 'Ask for repository access', canRun: true, inputs: { repository: { type: 'entity', blueprint: 'repository' } } };

const net = fakeFetch([
  { match: '/v1/actions/restart/targets', json: { entities: [{ blueprint: 'workload', key: 'checkout-api', title: 'checkout-api' }], approval: [], total: 1 } },
  { match: '/v1/actions/restart/run', json: { id: 'run-12', state: 'succeeded', summary: 'Restarted checkout-api' } },
  { match: '/v1/actions/restart?', json: RESTART },
  { match: '/v1/actions/access?', json: ACCESS },
  { match: '/v1/actions?', json: { actions: [...LIST, { id: 'restart', title: 'Restart a workload', home: { id: 'program:beacon', title: 'Beacon' }, lastRun: null }] } },
]);

/** A person, Ada, whose organization holds the catalog's ask token. Seeded once. */
const hub = world(
  async (t) => {
    const ada = await t.bearer('ada');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    return { ada };
  },
  { env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch },
);

/** The hub, and the catalog calls this test makes from here on. */
async function seeded() {
  const t = await hub();
  const from = net.calls.length;
  const browser = { 'x-forwarded-user': 'ada@example.com', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  return { t, ada: t.made.ada, browser, calls: () => net.calls.slice(from) };
}

describe("Orrery's self-service actions on a dashboard", () => {
  test("a form the hub draws never asks an input the catalog works out; any other opens in Orrery", async () => {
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
    expect(calls().map((c) => c.url)).toEqual(['https://catalog.example.com/v1/actions/restart?for=ada%40example.com', 'https://catalog.example.com/v1/actions/restart/targets?for=ada%40example.com&limit=50']);
    const access = await actionForm(t.ctx, ada.principal, 'access');
    expect(access.fields).toBeUndefined();
    expect(access.href).toBe('https://orrery.example.com/actions/access');
  });

  test("actions are read and run in the reader's name, never with the hub's reach; an agent's run is refused", async () => {
    const { t, ada, browser, calls } = await seeded();
    await pinnedActions(t.ctx, ada.principal, 'm');
    expect(calls().map((c) => [c.url, c.headers['authorization']])).toEqual([['https://catalog.example.com/v1/actions?for=ada%40example.com', 'Bearer ask-123']]);
    const res = await t.json('/api/v1/orrery/actions/restart/run', { method: 'POST', headers: browser, body: JSON.stringify({ target: 'workload:checkout-api', inputs: { reason: 'It hangs', notify: false } }) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ run: 'run-12', state: 'succeeded', message: 'Restarted checkout-api', link: 'https://orrery.example.com/actions/runs/run-12' });
    const ran = calls().find((c) => c.method === 'POST')!;
    expect(ran.url).toBe('https://catalog.example.com/v1/actions/restart/run');
    expect(JSON.parse(ran.body!)).toEqual({ entity: { blueprint: 'workload', key: 'checkout-api' }, inputs: { reason: 'It hangs', notify: false }, for: 'ada@example.com' });
    const agent = await t.json('/api/v1/orrery/actions/restart/run', { method: 'POST', headers: ada.headers, body: JSON.stringify({ inputs: {} }) });
    expect(agent.status).toBe(403);
    expect(calls().filter((c) => c.method === 'POST')).toHaveLength(1);
    // A run with nothing to run on names no entity.
    expect(await runAction(t.ctx, ada.principal, 'restart', { inputs: {} })).toMatchObject({ state: 'succeeded' });
    expect(JSON.parse(calls().filter((c) => c.method === 'POST')[1]!.body!)).toEqual({ inputs: {}, for: 'ada@example.com' });
  });
});
