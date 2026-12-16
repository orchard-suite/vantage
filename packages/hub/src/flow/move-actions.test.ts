/**
 * The Orrery actions a kind's moves start (VAN-3064): read from Orrery by the
 * event and the move, never kept in the kind, and attached by writing an `on`
 * entry into the action there, once.
 */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { fakeFetch, world } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { moveActions } from './move-actions.ts';
import { MOVED } from './move-actions-shape.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
/** Orrery's actions, one of which starts when an item of the kind enters doing, from anywhere. */
const catalog = (kind: string) => [
  { match: '/v1/actions?on=', json: { actions: [{ id: 'deploy', title: 'Deploy to test', defined: 'desk', on: [{ event: MOVED, where: { kind, to: 'doing' }, as: 'ada@example.com' }] }] } },
  { match: '/v1/actions/merge/on', json: { action: { id: 'merge', title: 'Merge the branch' }, on: [], added: true } },
  { match: '/v1/actions?for=', json: { actions: [{ id: 'deploy', title: 'Deploy to test' }, { id: 'merge', title: 'Merge the branch' }] } },
];

const shop = world(async (t) => {
  const me = await t.bearer('ada');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, me.principal.orgId, 'catalog-ask', 'ask-123');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await (await agent(t, me.headers)).call('vantage_write', { writes: [{ address: `${ws}/shop-work`, text: 'title: Shop work\nkind:\n  prefix: SW\n  name: Shop work\n  base: work-item\nviews: []\n' }] });
  return { me };
});

async function seeded() {
  const routes: { match: string; json: unknown }[] = [];
  const net = fakeFetch(routes);
  const t = await shop({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const kind = (await kindNamed(t.ctx.db, t.made.me.principal.orgId, 'SW'))!;
  routes.push(...catalog(kind.address));
  return { t, kind, path: `/api/v1/kinds/${kind.address.replace('/', ':')}/flow/actions`, calls: () => net.calls };
}

describe("the Orrery actions a kind's moves start", () => {
  test('each move shows the actions whose on names it, and the ones a lead may attach', async () => {
    const { t, kind } = await seeded();
    const into = kind.definition.moves.filter((m) => m.to === 'doing');
    expect(into.length).toBeGreaterThan(0);
    const got = (await moveActions(t.ctx, t.made.me.principal, kind.address, kind.definition.moves))!;
    for (const m of into) expect(got.byMove[`${m.from}>doing`]).toEqual([{ id: 'deploy', title: 'Deploy to test', href: 'https://orrery.example.com/actions/deploy' }]);
    expect(Object.keys(got.byMove).every((k) => k.endsWith('>doing'))).toBe(true);
    expect(got.offered.map((a) => a.id)).toEqual(['deploy', 'merge']);
  });

  test('attaching asks Orrery to add one on entry to the action, run as the person who attached it', async () => {
    const { t, kind, path, calls } = await seeded();
    const m = kind.definition.moves[0]!;
    const res = await t.json(path, { method: 'POST', headers: t.made.me.headers, body: JSON.stringify({ from: m.from, to: m.to, action: 'merge' }) });
    expect(res.status).toBe(200);
    expect(String(res.body['line'])).toContain('Merge the branch now starts');
    const sent = calls().filter((c) => c.method === 'POST');
    expect(sent.map((c) => c.url)).toEqual(['https://catalog.example.com/v1/actions/merge/on']);
    expect(JSON.parse(sent[0]!.body!)).toEqual({ event: MOVED, where: { kind: kind.address, from: m.from, to: m.to }, as: 'ada@example.com' });
    const none = await t.json(path, { method: 'POST', headers: t.made.me.headers, body: JSON.stringify({ from: m.to, to: 'nowhere', action: 'merge' }) });
    expect(none.status).toBe(422);
  });
});
