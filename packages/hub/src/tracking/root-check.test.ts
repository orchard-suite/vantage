/** The root kind's review is the check step (VAN-3152): the space's setting decides who passes it, a kind's own gate is said out loud, and an item at a person's gate names that person. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { kindOutline } from '../text/items.ts';
import { findItem } from './access.ts';
import { hasFact } from './facts.ts';
import { itemTurn } from './item-turn.ts';
import { kindNamed } from './kinds.ts';
import { waitingOnMe } from './mine.ts';
import { tick } from './tick.ts';
import { move, put } from './write.ts';

const ROOT = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const GATED = `title: Gated work
kind:
  prefix: GW
  name: Gated work
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How gated work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: signoff, text: Sign-off, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start, who: [author] }
      - { from: doing, to: signoff, label: hand in, who: [holder], needs: [note] }
      - { from: signoff, to: done, label: sign off, who: [owner], approval: true }
`;

/** The Shop space checks by proof, or with `person` by a person, and holds the root kind. */
const shop = (check?: 'person') => world(async (t) => {
  const owner = await t.bearer('author', { admin: true });
  const ws = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Shop' }) })).body['slug']);
  if (check) expect((await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ settings: { steps: { check } } }) })).status).toBe(200);
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: ROOT }) })).status).toBe(201);
  return { owner, ws };
});
const shops = { proof: shop(), person: shop('person') };

async function seeded(check?: 'person') {
  const t = await shops[check ?? 'proof']();
  const { owner, ws } = t.made;
  const p = owner.principal;
  const built = async (n: number) => {
    const { key } = await put(t.ctx, p, { kind: 'SW', title: `Cache the prices ${n}`, owner: 'me', body: '## Done when\n\n- A price shows in a second.\n' }, `p${n}`);
    await move(t.ctx, p, key, { to: 'doing' }, `s${n}`);
    await tick(t.ctx, p, key, { criterion: 1, check: 'bun test: 4 pass' }, `t${n}`);
    return (await findItem(t.ctx, p, key)).item;
  };
  return { t, owner, p, ws, built };
}

describe('the root review is the check (VAN-3152)', () => {
  test('at proof, an item whose every line is met goes to done by the hub, attested', async () => {
    const { built } = await seeded();
    const item = await built(1);
    expect(item.state).toBe('done');
    expect(item.grade).toBe('attested');
  });

  test('at person, it waits in review on its owner, who sees it, and it is no orphan', async () => {
    const { t, p, built } = await seeded('person');
    const item = await built(1);
    expect(item.state).toBe('review');
    const def = (await kindNamed(t.ctx.db, p.orgId, 'SW'))!.definition;
    const { turn } = await itemTurn(t.ctx, item, def);
    expect(turn?.whose).toBe('person');
    expect(turn?.text).toContain('to approve: this space has a person check');
    expect(await hasFact(t.ctx.db, item.id, 'orphan')).toBe(false);
    // The space lets a worker pass their own work unless it turns self approval off (VAN-2031), so it waits on its owner.
    expect((await waitingOnMe(t.ctx, p, 20)).keys).toContain(item.key);
  });

  test('an item asked for review with no Done when passes on its asker\'s word at proof', async () => {
    const { t, p } = await seeded();
    const { key } = await put(t.ctx, p, { kind: 'SW', title: 'Tidy the shelf', owner: 'me' }, 'n1');
    await move(t.ctx, p, key, { to: 'doing' }, 'n2');
    await move(t.ctx, p, key, { to: 'review', note: 'Tidied.' }, 'n3');
    const item = (await findItem(t.ctx, p, key)).item;
    expect(item.state).toBe('done');
    expect(item.grade).toBe('attested');
  });

  test("a kind with its own person's gate saves with a warning, and both outlines name the gate", async () => {
    const { t, owner, p, ws } = await seeded();
    const hub = await agent(t, owner.headers);
    const saved = await hub.call('vantage_write', { writes: [{ address: `${ws}/gated-work`, text: GATED }] });
    expect(saved).toContain('Warning: this space checks by proof, and this kind draws its own gate');
    expect(saved).toContain('sign off (signoff → done), by owner');
    expect(await kindOutline(t.ctx, p, 'GW', undefined)).toContain('its own gates, which no space setting reaches: sign off (signoff → done), by owner');
    expect(await kindOutline(t.ctx, p, 'SW', undefined)).toContain('checked by: proof');
    expect(await hub.call('vantage_outline', { address: ws })).toContain('its own gates, which no space setting reaches');
  });
});
