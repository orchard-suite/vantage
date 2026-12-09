/** Proof takes over the check (VAN-3135): a release reshapes every kind on the base, items left at the check are judged, the levels lay together, and a plan that waits says who approves it. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { judgeChecks, lacking } from './check-judge.ts';
import { kindNamed } from './kinds.ts';
import { relayShipped } from './register.ts';
import { cardOf } from './read.ts';
import { laySteps, levelsOf, spaceSteps, stepsText, stricter } from './steps.ts';
import { tick } from './tick.ts';
import { move, put } from './write.ts';
import { SHAPED, TEAM } from './footing-kit.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function seeded() {
  const t = await testApp();
  opened.push(t);
  const owner = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  return { t, ws, owner };
}

/** The kind as a release before this one laid it: the check a review by someone other than the worker, and no tick asked for before it. */
async function asBefore(t: TestApp, orgId: string): Promise<void> {
  const k = (await kindNamed(t.ctx.db, orgId, 'TW'))!;
  const moves = k.definition.moves.map((m) => {
    if (m.from === 'verifying' && m.to === 'shipping') return { from: m.from, to: m.to, label: m.label, who: m.who, independent: true, needs: m.needs };
    if (m.from === 'building' && m.to === 'verifying') return { ...m, needs: ['note'] };
    return m;
  });
  await t.ctx.db.query('update item_kinds set definition = $2 where id = $1', [k.id, JSON.stringify({ ...k.definition, moves })]);
}

describe('levels of a step', () => {
  test('the stricter level holds, a kind turns a step up and never down, and a space says who does each step', () => {
    expect(stricter('check', 'proof', 'agent')).toBe('agent');
    expect(stricter('check', 'person', 'agent')).toBe('person');
    expect(laySteps({ check: 'person' }, { check: 'proof', plan: 'person' })).toEqual({ check: 'person', plan: 'person' });
    expect(levelsOf(undefined, undefined)).toEqual({ plan: 'agent', check: 'proof' });
    expect(spaceSteps({ steps: { check: 'nobody' } })).toBeUndefined();
    expect(stepsText(levelsOf(undefined, { check: 'agent' }), ['triage'])).toEqual(['triage: the triage agent installed here', "plan approved by: the agent, in its person's session or under a standing delegation", 'checked by: a second agent that never held the item']);
    expect(lacking(`${SHAPED}- (person) The owner likes it.\n- It is fast.\n`, [])).toEqual(['1. A price shows in a second.', '2. (person) The owner likes it.', '3. It is fast.']);
    expect(lacking('Cache the prices.', [])).toBeUndefined();
  });
});

describe('a release that changes the base', () => {
  test('reshapes every kind on it at once, and items left at the check are judged: ticked ones pass, the rest go back with the lines named', async () => {
    const { t, owner } = await seeded();
    const p = owner.principal;
    await asBefore(t, p.orgId);
    for (const [n, title] of ['Cache the prices', 'Cache the stock', 'Cache the baskets'].entries()) {
      await put(t.ctx, p, { kind: 'TW', title, owner: 'me', labels: { size: 'small' }, body: `${SHAPED}- It is fast.\n` }, `p${n}`);
      for (const to of ['shaping', 'ready', 'building']) await move(t.ctx, p, `AUTH-${n + 1}`, { to }, `${to}${n}`);
    }
    // Under the old lifecycle both reach the check; one with every line ticked, one with a line short.
    for (const c of [1, 2]) await tick(t.ctx, p, 'AUTH-1', { criterion: c, check: 'bun test: 4 pass' }, `t${c}`);
    await tick(t.ctx, p, 'AUTH-2', { criterion: 1, check: 'bun test: 2 pass' }, 't3');
    for (const key of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await move(t.ctx, p, key, { to: 'verifying', note: 'Built.' }, `v${key}`);
    // One whose body lost its Done when while it waited: proof can never pass it.
    await t.ctx.db.query('update item_bodies set text = $2 where id = $1', [(await findItem(t.ctx, p, 'AUTH-3')).item.bodyId, 'Cache the baskets.']);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('verifying');

    expect(await relayShipped(t.ctx.db, t.ctx.log)).toBe(1);
    expect((await kindNamed(t.ctx.db, p.orgId, 'TW'))!.definition.moves.find((m) => m.from === 'verifying' && m.to === 'shipping')?.step).toBe('check');
    expect(await relayShipped(t.ctx.db, t.ctx.log)).toBe(0);

    expect(await judgeChecks(t.ctx)).toEqual({ passed: 1, back: 2 });
    expect((await findItem(t.ctx, p, 'AUTH-3')).item.state).toBe('building');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('shipping');
    const back = await findItem(t.ctx, p, 'AUTH-2');
    expect(back.item.state).toBe('building');
    const note = (await t.ctx.db.query<{ note: string }>("select data->>'note' as note from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [back.item.id]))[0]!.note;
    expect(note).toContain('this line lacks evidence: 2. It is fast.');
    // Judged once: nothing waits at the check now.
    expect(await judgeChecks(t.ctx)).toEqual({ passed: 0, back: 0 });
  });
});

describe('a plan that waits on its approval', () => {
  test('says who approves it, and that no delegation lets an agent approve it alone; at person, a person', async () => {
    const { t, ws, owner } = await seeded();
    const p = owner.principal;
    await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: SHAPED }, 'p1');
    await move(t.ctx, p, 'AUTH-1', { to: 'shaping' }, 'm1');
    const turn = async (): Promise<string | undefined> => (await cardOf(t.ctx, p, await findItem(t.ctx, p, 'AUTH-1'))).turn;
    expect(await turn()).toContain('or their agent in a session they start, to approve its plan: no standing delegation lets an agent approve it alone');
    expect((await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ settings: { steps: { plan: 'person' } } }) })).status).toBe(200);
    expect(await turn()).toContain('to approve its plan: this space has a person approve plans');
  });
});
