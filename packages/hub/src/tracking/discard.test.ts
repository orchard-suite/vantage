/**
 * Discarding an item made by mistake (VAN-3109): only a closed item
 * nothing needs, by its owner, its workspace's owner, or an admin, never a
 * background run; it leaves every list, search, query, count, and goals
 * page, its key answers one line, and a restore brings it back.
 */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { HttpError } from '../http.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { read as readText } from '../text/read.ts';
import { findItem } from './access.ts';
import { find, get } from './read.ts';
import { link, move, put } from './write.ts';
import { discard, restore } from './discard.ts';
import { runCommand } from './command.ts';
import { goalsView } from './goals-view.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

type T = Awaited<ReturnType<typeof testApp>>;

/** Ada keeps her goals in her own workspace; an import put two of them there twice. */
async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const a = ada.principal;
  const mine = (await workspaceAt(t.ctx, a, '~', 'author')).slug;
  expect((await t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: My goals\nkind: { prefix: PER, name: My goals, base: goal }\nviews: []\n' }) })).status).toBe(201);
  await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 40 } }, 'p1');
  await put(t.ctx, a, { kind: 'PER', title: 'Speak once', owner: 'me', labels: { year: 2027, weight: 60 } }, 'p2');
  await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 40 } }, 'p3');
  await put(t.ctx, a, { kind: 'PER', title: 'Speak once', owner: 'me', labels: { year: 2027, weight: 60 } }, 'p4');
  for (const key of ['PER-3', 'PER-4']) await move(t.ctx, a, key, { to: 'dropped', note: 'A copy the import made.' }, `drop-${key}`);
  return { t, ada, a, mine };
}

const keysOf = async (t: T, p: Awaited<ReturnType<T['bearer']>>['principal'], q: Parameters<typeof find>[2] = { kinds: ['PER'] }) => (await find(t.ctx, p, q)).rows.map((r) => r.key).sort();

describe('discard (VAN-3109)', () => {
  test('an open item is refused; a closed one leaves every list, search, query, count, and the goals page', async () => {
    const { t, a, mine } = await world();
    expect((await refusal(discard(t.ctx, a, 'PER-1', { note: 'A mistake.' }, 'x1'))).status).toBe(409);
    expect((await refusal(discard(t.ctx, a, 'PER-3', { note: ' ' }, 'x2'))).status).toBe(400);
    const dry = await discard(t.ctx, a, 'PER-3', { note: 'A copy the import made.', to: 'PER-1', dryRun: true }, 'x3');
    expect(dry.line).toContain('dry run: discarding PER-3 (Learn Go) hides it from every list');
    expect(dry.line).toContain('Nothing blocks it');
    expect(await keysOf(t, a)).toEqual(['PER-1', 'PER-2', 'PER-3', 'PER-4']);
    expect((await discard(t.ctx, a, 'PER-3', { note: 'A copy the import made.', to: 'PER-1' }, 'd1')).line).toBe('PER-3 discarded; see PER-1');
    expect(await keysOf(t, a)).toEqual(['PER-1', 'PER-2', 'PER-4']);
    expect(await keysOf(t, a, { kinds: ['PER'], q: 'Learn' })).toEqual(['PER-1']);
    expect((await find(t.ctx, a, { kinds: ['PER'], countBy: 'state' })).total).toBe(3);
    expect((await readText(t.ctx, a, ['?kind: PER state: dropped'])).text).not.toContain('PER-3');
    const me = (await goalsView(t.ctx, a, mine, 2027)).person!;
    expect(me.dropped.map((g) => g.key)).toEqual(['PER-4']);
    expect(me.weight).toBe(100);
  });

  test('its key answers one line, with when, who, why, and what replaced it', async () => {
    const { t, a } = await world();
    await discard(t.ctx, a, 'PER-3', { note: 'A copy the import made.', to: 'PER-1' }, 'd1');
    const gone = await refusal(findItem(t.ctx, a, 'PER-3'));
    expect(gone.status).toBe(410);
    expect(gone.message).toMatch(/^PER-3 is discarded: .+ discarded it on \d{4}-\d{2}-\d{2}, saying "A copy the import made."; see PER-1\./);
    expect((await readText(t.ctx, a, ['PER-3'])).text).toContain('PER-3 is discarded');
    const [c] = await get(t.ctx, a, ['PER-3']);
    expect(c && 'card' in c).toBe(false);
    // Every write to it is refused the same way.
    expect((await refusal(move(t.ctx, a, 'PER-3', { to: 'active' }, 'm1'))).status).toBe(410);
  });

  test('a live part-of link refuses it, and a relates link stays and reads as discarded', async () => {
    const { t, a } = await world();
    await put(t.ctx, a, { kind: 'PER', title: 'Read one Go book', owner: 'me', parent: 'PER-4', labels: { year: 2027 } }, 'p5');
    const dry = await discard(t.ctx, a, 'PER-4', { note: 'A copy.', dryRun: true }, 'x1');
    expect(dry.line).toContain('It is refused now: live items need it: PER-5 (part-of)');
    const no = await refusal(discard(t.ctx, a, 'PER-4', { note: 'A copy.' }, 'x2'));
    expect(no.status).toBe(409);
    expect(no.message).toContain('PER-5 (part-of)');
    await link(t.ctx, a, 'PER-1', { rel: 'relates', target: 'PER-3' }, 'l1');
    expect((await discard(t.ctx, a, 'PER-3', { note: 'A copy.', to: 'PER-1' }, 'd1')).line).toBe('PER-3 discarded; see PER-1; these links to it stay and read "discarded, see PER-1": PER-1 (relates)');
    expect((await readText(t.ctx, a, ['PER-1#links'])).text).toContain('Relates to:\n  PER-3 (discarded, see PER-1)');
  });

  test('restore brings it back as it was, by the same people', async () => {
    const { t, a, mine } = await world();
    await discard(t.ctx, a, 'PER-3', { note: 'A copy.' }, 'd1');
    expect((await restore(t.ctx, a, 'PER-3', { note: 'It was real after all.' }, 'r1')).line).toBe('PER-3 restored; it is dropped, as it was');
    expect(await keysOf(t, a)).toEqual(['PER-1', 'PER-2', 'PER-3', 'PER-4']);
    expect((await findItem(t.ctx, a, 'PER-3')).item.title).toBe('Learn Go');
    expect((await goalsView(t.ctx, a, mine, 2027)).person!.dropped.map((g) => g.key).sort()).toEqual(['PER-3', 'PER-4']);
    const history = (await readText(t.ctx, a, ['PER-3#history'])).text;
    expect(history).toContain('discarded it');
    expect(history).toContain('restored it');
    expect((await restore(t.ctx, a, 'PER-3', { note: 'It was real after all.' }, 'r1')).status).toBe('repeat');
    expect((await restore(t.ctx, a, 'PER-3', {}, 'r3')).line).toBe('unchanged: PER-3 is not discarded');
  });

  test('a background run is refused; an agent in a session discards for its person', async () => {
    const { t, a } = await world();
    const agent = { id: 'agent-1', label: 'laptop' };
    const run = await refusal(discard(t.ctx, { ...a, agent, background: { kind: 'delegation', ref: 'DLG-1' } }, 'PER-3', { note: 'A copy.' }, 'b1'));
    expect(run.status).toBe(403);
    expect(run.message).toContain('a background run, an app, or an automation token never discards an item');
    expect((await discard(t.ctx, { ...a, agent }, 'PER-3', { note: 'A copy.' }, 's1')).line).toBe('PER-3 discarded');
    const restored = await refusal(restore(t.ctx, { ...a, agent, background: { kind: 'routine', ref: 'RTN-1' } }, 'PER-3', {}, 'b2'));
    expect(restored.status).toBe(403);
  });

  test("someone who is not its owner, its workspace's owner, or an admin is refused", async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const bob = await t.bearer('bob');
    const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
    expect((await t.json(`/api/v1/workspaces/${team}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Work\nkind: { prefix: SW, name: Work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    expect((await t.json(`/api/v1/workspaces/${team}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: bob.principal.userId }) })).status).toBeLessThan(300);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Fix the cart', owner: 'me' }, 'w1');
    await move(t.ctx, ada.principal, 'SW-1', { to: 'dropped', note: 'Made twice.' }, 'v1');
    const no = await refusal(discard(t.ctx, bob.principal, 'SW-1', { note: 'Made twice.' }, 'b1'));
    expect(no.status).toBe(403);
    expect(no.message).toBe("only SW-1's owner, the owner of its kind's workspace, or an org admin discards it");
  });

  test('a command discards what its query found, each its own event, with its note', async () => {
    const { t, a } = await world();
    expect((await refusal(runCommand(t.ctx, a, 'kind: PER state: dropped | discard', 'c0'))).message).toContain('a discard says why');
    expect((await refusal(runCommand(t.ctx, a, 'kind: PER state: dropped | discard note: x label: weight=1', 'c1'))).message).toContain('a discard stands alone');
    const r = await runCommand(t.ctx, a, 'kind: PER state: dropped label: year=2027 | discard note: "Copies the import made."', 'c2');
    expect(r.lines).toEqual(['PER-3 discarded', 'PER-4 discarded']);
    expect(await keysOf(t, a)).toEqual(['PER-1', 'PER-2']);
    expect((await refusal(findItem(t.ctx, a, 'PER-4'))).message).toContain('saying "Copies the import made."');
  });

  test('over HTTP, with a dry run first', async () => {
    const { t, ada } = await world();
    const post = (path: string, body: unknown, key: string) => t.json(`/api/v1/items/${path}`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
    const dry = await post('PER-3/discard', { note: 'A copy.', dryRun: true }, 'h1');
    expect(dry.status).toBe(200);
    expect(String(dry.body['line'])).toContain('dry run');
    expect((await post('PER-3/discard', { note: 'A copy.', to: 'PER-1' }, 'h2')).status).toBe(200);
    // Sent twice with one key, it lands once.
    expect((await post('PER-3/discard', { note: 'A copy.', to: 'PER-1' }, 'h2')).body['status']).toBe('repeat');
    expect((await t.json('/api/v1/items/PER-3', { headers: ada.headers })).status).toBe(410);
    expect((await post('PER-3/restore', {}, 'h3')).status).toBe(200);
    expect((await t.json('/api/v1/items/PER-3', { headers: ada.headers })).status).toBe(200);
  });
});
