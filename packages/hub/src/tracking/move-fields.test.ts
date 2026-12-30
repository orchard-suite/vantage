/** What a move asks for and sets (VAN-3175 point 5): the gate refuses without it, its form says it, the values and what the move sets land in one write, and a kind that names what it lacks is refused. */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { world } from '../testing.ts';
import { applyChanges, changesFrom, lifecycleKey } from './kind-changes.ts';
import { kindOf, shippedDef } from './kinds.ts';
import { asDrawn } from './proof-shows.ts';
import { put } from './write.ts';

const refusal = (p: Promise<unknown>): Promise<string> => p.then(() => 'taken', (e: Error) => e.message);
const MOVES = `
      - { from: backlog, to: in-progress, owner: actor }
      - { from: in-progress, to: todo, needs: [label:refund, owner], form: [label:reason, label:refund, label:order], set: { blocked: null, priority: high }, owner: asker }
      - { from: todo, to: backlog, owner: none }`;
const RETURNS = (moves = MOVES): string => `title: Returns
kind:
  name: Returns
  base: people-work
  labels:
    - { name: order, type: text, required: true }
    - { name: reason, type: choice, choices: [damaged, late] }
    - { name: refund, type: number, min: 1 }
    - { name: blocked, type: text }
    - { name: priority, type: choice, choices: [high, low] }
  changes:
    moves:${moves}
views: []
`;

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  const slug = String(ws.body['slug']);
  const kind = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: RETURNS() }) });
  if (kind.status !== 201) throw new Error(JSON.stringify(kind.body));
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob', org_id, id, 'user', $2, 'author' from workspaces where slug = $1", [slug, bob.principal.userId]);
  return { ada, bob, slug };
});

async function seeded() {
  const t = await shop();
  type Who = typeof t.made.ada;
  const call = async (who: Who, method: string, path: string, body?: object) => t.json(`/api/v1/items${path}`, { method, headers: { ...who.headers, 'idempotency-key': crypto.randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const file = (labels: object) => call(t.made.ada, 'PUT', '', { kind: `${t.made.slug}/returns`, title: 'A cracked cup', labels: { type: 'task', ...labels } });
  const row = async (key: string) => (await t.ctx.db.query<{ state: string; labels: Record<string, unknown>; owner_id: string | null }>('select state, labels, owner_id from items where key = $1', [key]))[0]!;
  return { t, ...t.made, call, file, row };
}

describe('a move asks for and sets the fields its kind names', () => {
  test('a new item without a field its kind needs is refused, whatever the type of the field', async () => {
    const { t, ada, slug } = await seeded();
    // As a hub in use holds a write to it, where a test's own hub lets a fixture leave one out.
    const file = (labels: Record<string, string>) => put({ ...t.ctx, loose: undefined }, ada.principal, { kind: `${slug}/returns`, title: 'A cracked cup', labels: { type: 'task', ...labels } }, crypto.randomUUID());
    expect(await refusal(file({}))).toContain('needs its order');
    expect((await file({ order: '1001' })).key).toBeTruthy();
  });

  test('a move without the field it needs is refused, its form shows what the item holds, and the values and what it sets land with it', async () => {
    const { ada, bob, call, file, row } = await seeded();
    const key = String((await file({ order: '1001', reason: 'late', blocked: 'waiting on the courier', priority: 'low' })).body['key']);
    // Whoever starts it takes it.
    expect((await call(bob, 'POST', `/${key}/move`, { to: 'in-progress' })).status).toBe(200);
    expect((await row(key)).owner_id).toBe(bob.principal.userId);
    const no = await call(bob, 'POST', `/${key}/move`, { to: 'todo', labels: { reason: 'damaged' } });
    expect(no.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(no.body)).toContain('label refund set first');
    // A refused move leaves nothing behind.
    expect([(await row(key)).state, (await row(key)).labels['reason']]).toEqual(['in-progress', 'late']);
    const { body } = await call(bob, 'GET', `/${key}/moves?to=todo`);
    expect(((body['ask'] as { inputs: { need: string; value?: unknown; optional?: true }[] }).inputs).map((i) => [i.need, i.value ?? null, !!i.optional])).toEqual([['label:reason', 'late', true], ['label:refund', null, false], ['label:order', '1001', false]]);
    expect((await call(bob, 'POST', `/${key}/move`, { to: 'todo', labels: { reason: 'damaged', refund: 12, blocked: 'still' } })).status).toBe(200);
    const after = await row(key);
    // What the move sets stands over a value sent with it, and the item goes back to who asked.
    expect([after.state, after.owner_id]).toEqual(['todo', ada.principal.userId]);
    expect(after.labels).toMatchObject({ reason: 'damaged', refund: 12, priority: 'high' });
    expect('blocked' in after.labels).toBe(false);
    expect((await call(bob, 'POST', `/${key}/move`, { to: 'backlog' })).status).toBe(200);
    expect((await row(key)).owner_id).toBeNull();
  });

  test('a kind whose move names a field it lacks, or a value the label refuses, is refused', () => {
    const kind = (move: string) => kindOf(parseDocumentText(RETURNS(`\n      - { from: todo, to: in-progress, ${move} }`)).document!, shippedDef('people-work'));
    expect(() => kind('form: [label:colour]')).toThrow('shows label colour on its form');
    expect(() => kind('set: { refund: 0 }')).toThrow('sets a label it cannot');
    expect(() => kind('set: { order: null }')).toThrow('never cleared');
  });

  test('what a move asks for and sets survives a kind being written as its changes from a base', () => {
    const base = shippedDef('people-work');
    const def = asDrawn(kindOf(parseDocumentText(RETURNS()).document!, base)!);
    const bare = { ...def, drawn: undefined, moves: def.moves.map(({ form: _f, set: _s, owner: _o, ...m }) => m) };
    for (const [from, to] of [[bare, def], [def, bare]] as const) expect(lifecycleKey(applyChanges('Returns', changesFrom(from, to)!, from))).toBe(lifecycleKey(to));
    expect(lifecycleKey(bare)).not.toBe(lifecycleKey(def));
  });
});
