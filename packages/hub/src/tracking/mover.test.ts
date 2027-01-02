/** One fold says who moves next on every open thing (ORC-4026): the card, the next turn, and the catalog row read it, and nobody is a fault the check mends or raises. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { inventoryOf } from '../catalog/inventory.ts';
import { findItem } from './access.ts';
import { cardOf } from './read.ts';
import { itemTurn } from './item-turn.ts';
import { SHAPED } from './footing-kit.ts';
import { answerQuestion, ask } from './questions.ts';
import { claim } from './work.ts';
import { link, move, put } from './write.ts';
import { faultsBySpace, moversOf } from './movers.ts';
import { HUB_QUEUE, moverOf } from './mover.ts';
import type { ItemState } from './state.ts';
import { mendMovers, retireOwnerQuestions } from './mover-mend.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { append, HUB, stateById } from './store.ts';
import { goPass } from './go-check.ts';
import { hubAsksOf } from './questions.ts';
import { seeded as mirrorSeeded, ticket } from '../sources/mirror-kit.ts';

const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** A team space with three approved plans: one nobody started, one that waits on it, and one handed to agents. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  expect(made.status).toBe(201);
  const slug = (made.body['slug'] ?? (made.body['workspace'] as { slug: string } | undefined)?.slug) as string;
  expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
  const keys: string[] = [];
  for (const [i, title] of ['Cache the prices', 'Show the cached prices', 'Warm the cache'].entries()) {
    const { key } = await put(t.ctx, p, { kind: 'SB', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${i}`);
    await move(t.ctx, p, key, { to: 'shaping' }, `s${i}`);
    await move(t.ctx, p, key, { to: 'ready' }, `r${i}`);
    keys.push(key);
  }
  await link(t.ctx, p, keys[1]!, { rel: 'waits-on', target: keys[0]! }, 'l2');
  await put(t.ctx, p, { item: keys[2]!, delegate: true }, 'd3');
  return { keys, p, slug };
});

async function seeded() {
  const t = await base();
  const { keys, p, slug } = t.made;
  const mover = async (key: string) => {
    const f = await findItem(t.ctx, p, key);
    return { card: (await cardOf(t.ctx, p, f)).mover, fold: (await itemTurn(t.ctx, f.item, f.kind.definition)).turn?.mover };
  };
  return { t, p, keys, mover, slug };
}

describe('who moves next', () => {
  test('is a person, a queue, or a run, and the card says the one the next turn folds', async () => {
    const { t, p, keys, mover } = await seeded();
    const [one, two, three] = keys as [string, string, string];
    expect((await mover(one)).fold).toMatchObject({ kind: 'person', who: p.userId });
    expect((await mover(one)).card).toMatch(/^person ada@example\.com, since \d{4}-\d{2}-\d{2} \d{2}:\d{2} [A-Z]+$/);
    // A wait on another item is the hub's: it frees it when that one closes.
    expect((await mover(two)).fold).toMatchObject({ kind: 'queue', who: 'hub' });
    expect((await mover(three)).fold).toMatchObject({ kind: 'queue', who: `agents:${p.userId}` });

    // An agent's claim makes the run its mover, since the claim.
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const run: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await claim(t.ctx, run, three, undefined, 'c3');
    const claimed = await mover(three);
    expect(claimed.fold).toMatchObject({ kind: 'run', who: 'run-a' });
    expect(claimed.card).toStartWith('run run-a, since ');

    // A question waits on the person it asks, since it was asked, even while the run holds it.
    await ask(t.ctx, run, three, 'Which region holds the cache?', 'q3', { header: 'Region', why: 'The deploy waits on it.', words: true, asks: 'yours' });
    const asked = (await mover(three)).fold!;
    const q = (await findItem(t.ctx, p, three)).item.questions[0]!;
    expect(asked).toEqual({ kind: 'person', who: p.userId, since: q.at });
  });

  test("an open item's catalog row carries its mover, and its space counts the ones nobody moves", async () => {
    const { t, p, keys } = await seeded();
    const unowned = (await put(t.ctx, p, { kind: 'SB', title: 'Retire the old cache', owner: null }, 'u1')).key;
    const movers = await moversOf(t.ctx, p.orgId);
    expect(movers.find((m) => m.item.key === unowned)?.mover).toMatchObject({ kind: 'nobody', fault: 'unowned' });
    const rows = await inventoryOf(t.ctx.db, p.orgId, 'https://hub.example', { members: false, movers });
    const row = (key: string) => rows.find((e) => e.blueprint.endsWith('item') && e.title.startsWith(`${key} `))?.fields;
    expect(row(keys[0]!)).toMatchObject({ mover: 'person', mover_id: 'ada@example.com' });
    expect(row(keys[2]!)).toMatchObject({ mover: 'queue', mover_id: 'agents:ada@example.com' });
    expect(row(unowned)).toMatchObject({ mover: 'nobody', mover_id: 'unowned' });
    expect(row(keys[0]!)?.['mover_since_at']).toEqual(expect.any(String));
    const counted = rows.filter((e) => e.blueprint.endsWith('workspace') && e.fields['no_mover'] === 1);
    expect(counted.map((e) => e.fields['faults'])).toEqual([['unowned=1']]);
    expect(faultsBySpace(movers).get(movers.find((m) => m.item.key === unowned)!.item.workspaceId)).toEqual({ orphan: 0, unowned: 1 });
  });

  test('the check gives an item with no owner to the person who asked for it, and asks nobody', async () => {
    const { t, p } = await seeded();
    const unowned = (await put(t.ctx, p, { kind: 'SB', title: 'Retire the old cache', owner: null }, 'u1')).key;
    await goPass(t.ctx, p.orgId);
    const item = (await findItem(t.ctx, p, unowned)).item;
    expect(item.owner).toEqual({ kind: 'user', id: p.userId });
    expect(item.questions).toHaveLength(0);
    expect((await mendMovers(t.ctx, p.orgId, [item.id])).size).toBe(0);
    // Two checks at once both read it as unowned; the second finds the owner the first gave, and asks nothing.
    const twice = (await findItem(t.ctx, p, (await put(t.ctx, p, { kind: 'SB', title: 'Retire the old queue', owner: null }, 'u2')).key)).item;
    await Promise.all([mendMovers(t.ctx, p.orgId, [twice.id]), mendMovers(t.ctx, p.orgId, [twice.id])]);
    expect((await findItem(t.ctx, p, twice.key)).item.questions).toHaveLength(0);
  });

  test('a ticket a tracker mirrors is never asked who owns it, and an owner question left open on one is withdrawn', async () => {
    const s = await mirrorSeeded();
    const p = s.ada.principal;
    await s.push([ticket('SHOP-1', { fields: { 'Issue Type': { type: 'choice', values: ['Task'] }, Status: { type: 'choice', values: ['To Do'] } } })]);
    const item = (await findItem(s.t.ctx, p, 'SHOP-1')).item;
    expect(item.owner).toBeNull();
    await goPass(s.t.ctx, p.orgId);
    expect((await findItem(s.t.ctx, p, 'SHOP-1')).item.questions).toEqual([]);

    // A question raised before the rule: the next pass withdraws it, though nothing touched the item.
    await itemTransaction(s.t.ctx.db, async (tx) => {
      const before = (await stateById(tx, item.id, true))!;
      await hubAsksOf(tx, p.orgId, before, [{ kind: 'user', id: p.userId }], { text: 'Who answers for SHOP-1?', shape: { header: 'Who owns it?', why: 'Nobody moves it until it has an owner.', words: true, before: 'It has no owner.', silent: 'It stays with nobody.' } }, () => []);
    });
    expect((await findItem(s.t.ctx, p, 'SHOP-1')).item.questions).toHaveLength(1);
    expect((await mendMovers(s.t.ctx, p.orgId, [])).get('SHOP-1')).toBe('withdrawn');
    expect((await findItem(s.t.ctx, p, 'SHOP-1')).item.questions).toEqual([]);
  });

  /** An item with no owner that no rule covers: nobody asked for it, and its space has no owner. `people` are granted the space by name. */
  async function ruleless(people: readonly string[]) {
    const s = await seeded();
    const { t, p } = s;
    const key = (await put(t.ctx, p, { kind: 'SB', title: 'Retire the old cache', owner: null }, 'u1')).key;
    const item = (await findItem(t.ctx, p, key)).item;
    await t.ctx.db.query('update item_rows set asker_id = null where id = $1', [item.id]);
    await t.ctx.db.query('update workspaces set owner_user_id = null where id = $1', [item.workspaceId]);
    await t.ctx.db.query('delete from grants where workspace_id = $1', [item.workspaceId]);
    const ids: string[] = [];
    for (const name of people) {
      const who = name === 'ada' ? p : (await t.bearer(name)).principal;
      ids.push(who.userId);
      await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ($1, $2, $3, 'user', $4, 'author')", [`g-${name}`, p.orgId, item.workspaceId, who.userId]);
    }
    return { ...s, key, id: item.id, ids };
  }

  test("when no rule names an owner, the hub picks one of the space's people and asks nobody (VAN-3186)", async () => {
    const { t, p, key, id, ids } = await ruleless(['ada', 'bob']);
    expect((await mendMovers(t.ctx, p.orgId, [id])).get(key)).toBe('owned');
    const after = (await findItem(t.ctx, p, key)).item;
    // Ada made the item, so she is the hub's pick.
    expect(after.owner).toEqual({ kind: 'user', id: ids[0]! });
    expect(after.questions).toHaveLength(0);
  });

  test('a space with one person gives them the item, and a space with none is logged', async () => {
    const one = await ruleless(['ada']);
    expect((await mendMovers(one.t.ctx, one.p.orgId, [one.id])).get(one.key)).toBe('owned');
    expect((await findItem(one.t.ctx, one.p, one.key)).item.owner).toEqual({ kind: 'user', id: one.p.userId });
  });

  test('an open question of the old kind is taken back, and its item gets the owner the rule names', async () => {
    const { t, p } = await seeded();
    const key = (await put(t.ctx, p, { kind: 'SB', title: 'Retire the old cache', owner: null }, 'u1')).key;
    const { item, kind } = await findItem(t.ctx, p, key);
    await itemTransaction(t.ctx.db, async (tx) => {
      const s = (await stateById(tx, item.id, true))!;
      const members = await membersOf(tx, p.orgId, kind.definition);
      await append(tx, { orgId: p.orgId, itemId: s.id, before: s, data: { type: 'asked', id: 'q-old', text: `**Who answers for ${key}?** Name its owner.`, header: 'Who owns it?', why: 'Nobody moves it until it has an owner.', words: true, to: [{ kind: 'user', id: p.userId }], by: null }, actor: HUB, key: undefined, answer: `${key}: asked its person`, named: (x) => namedBy(kind.definition, x, members) });
    });
    expect((await findItem(t.ctx, p, key)).item.questions).toHaveLength(1);
    expect(await retireOwnerQuestions(t.ctx.db)).toBe(1);
    const after = (await findItem(t.ctx, p, key)).item;
    expect(after.questions).toHaveLength(0);
    expect(after.owner).toEqual({ kind: 'user', id: p.userId });
    expect(await retireOwnerQuestions(t.ctx.db)).toBe(0);
  });

  test("started work whose check names its person waits on its steps once the rule that started work asks nothing refuses its card, and stays theirs when no rule does", () => {
    const item = { owner: { kind: 'user', id: 'u1' }, stateSince: '2026-12-01T00:00:00.000Z', questions: [], labels: {}, holders: [] } as unknown as ItemState;
    const go = { move: 'person' as const, at: '2026-12-02T00:00:00.000Z' };
    const asked = { whose: 'owner' as const, text: 'its owner, to hold or stop it', person: { as: 'owner' as const, who: item.owner } };
    expect(moverOf({ item, go, turn: { whose: 'waits', text: 'the steps it waits on', ruled: 'order-asks-nothing' } })).toMatchObject({ kind: 'queue', who: HUB_QUEUE });
    expect(moverOf({ item, go, turn: asked })).toMatchObject({ kind: 'person', who: 'u1' });
  });

  test('a request on a service desk is nobody\'s, a fault, while the triage job reads it', () => {
    const item = { owner: null, stateSince: '2026-12-01T00:00:00.000Z', questions: [], labels: {}, holders: [] } as unknown as ItemState;
    expect(moverOf({ item, turn: { whose: 'agents', job: true, text: 'the triage agent' } })).toMatchObject({ kind: 'queue', who: HUB_QUEUE });
    expect(moverOf({ item, turn: { whose: 'agents', text: 'the agents acting for nobody' } })).toMatchObject({ kind: 'nobody', fault: 'unowned' });
  });
});
