/** A kind that takes a label off, by itself or by moving onto another base, names where its items' values go: a relabel map, beside the restate map (VAN-3085). */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { headVersionOf, world } from '../testing.ts';
import { findItem } from './access.ts';
import { kindOf } from './kinds.ts';
import { history } from './read.ts';
import { move, put } from './write.ts';

const kind = (yaml: string) => kindOf(parseDocumentText(yaml, 'k.vantage.yaml').document!);

/** A team's goals, kept until now as roadmap items: they hold priority and promised. */
const OLD = `title: Team goals
kind: { prefix: TG, name: Team goals, base: roadmap-item }
views: []
`;

const spaces = new Map<string, ReturnType<typeof space>>();
function space(yaml: string) {
  return world(async (t) => {
    const owner = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    const slug = (await t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'TG')"))[0]!.slug;
    return { owner, ws, slug };
  });
}

async function seeded(yaml = OLD) {
  if (!spaces.has(yaml)) spaces.set(yaml, space(yaml));
  const t = await spaces.get(yaml)!();
  const { owner, ws, slug } = t.made;
  const save = async (text: string) => t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ yaml: text, expectedVersion: await headVersionOf(t, ws, slug) }) });
  return { t, owner, save };
}

describe('a relabel map', () => {
  test('names only labels the kind no longer has, each to a label it has, or drop', () => {
    expect(() => kind('kind: { prefix: TG, name: T, base: goal, relabel: { weight: drop } }\nviews: []\n')).toThrow('relabels weight, which it still has');
    expect(() => kind('kind: { prefix: TG, name: T, base: goal, labels: [{ name: part, type: choice, several: true, choices: ["a, b"] }] }\nviews: []\n')).toThrow('no choice may hold that: a, b');
    expect(() => kind('kind: { prefix: TG, name: T, base: goal, relabel: { horizon: nowhere } }\nviews: []\n')).toThrow('relabels horizon to nowhere, which it does not have');
    expect(kind('kind: { prefix: TG, name: T, base: goal, relabel: { horizon: drop, promised: due } }\nviews: []\n')?.relabel).toEqual({ horizon: 'drop', promised: 'due' });
  });
});

describe('moving a kind in use onto another base', () => {
  test('a save that would strand a label is refused; one with a relabel map drops or moves it, keeps the history, and later changes land', async () => {
    const { t, owner, save } = await seeded();
    const a = owner.principal;
    await put(t.ctx, a, { kind: 'TG', title: 'Ship faster', labels: { priority: 'high', promised: '2027-06-30' } }, 'p1');
    await put(t.ctx, a, { kind: 'TG', title: 'Spend less', labels: { priority: 'medium' } }, 'p2');
    // A label the hub keeps on an item itself, which the kind never had, holds up no change to the kind.
    await t.ctx.db.query(`update item_rows set labels = labels || '{"checkpoint": "mid-year"}' where key = 'AUTH-2'`);
    expect((await save(OLD.replace('base: roadmap-item }', 'base: roadmap-item, labels: [{ name: team, type: text }] }'))).status).toBe(200);
    await t.ctx.db.query("update item_rows set labels = labels - 'checkpoint' where key = 'AUTH-2'");
    const onGoal = (extra: string): string => OLD.replace('base: roadmap-item }', `base: goal, restate: { planned: draft, building: active, reported: achieved, shipped: achieved }${extra} }`);
    const refused = await save(onGoal(''));
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('holding label priority (AUTH-1, AUTH-2), which it would no longer have; name it under kind.relabel (priority: <label> or drop)');
    // A value the new label refuses names the items it would break.
    expect(JSON.stringify((await save(onGoal(', relabel: { priority: drop, promised: weight }'))).body)).toContain('relabels promised to weight, and 1 item(s) hold a value weight refuses (AUTH-1: 2027-06-30)');
    expect((await save(onGoal(', relabel: { priority: drop, promised: due }'))).status).toBe(200);
    const one = await findItem(t.ctx, a, 'AUTH-1');
    expect(one.item.labels).toEqual({ due: '2027-06-30' });
    expect(one.item.state).toBe('draft');
    expect((await findItem(t.ctx, a, 'AUTH-2')).item.labels).toEqual({});
    expect((await history(t.ctx, one)).lines.join('\n')).toContain('updated it after its steps changed: due set to 2027-06-30, priority taken off, promised taken off');
    // Every later change lands, as it would on any goal.
    expect((await put(t.ctx, a, { item: 'AUTH-1', labels: { year: 2027, weight: 60 } }, 'c1')).status).toBe('done');
    expect((await move(t.ctx, a, 'AUTH-1', { to: 'active' }, 'm1')).status).toBe('done');
  });
});

describe('a base that takes a label off', () => {
  test('reaches the kinds built on it: refused while one strands, and its relabel map moves their items', async () => {
    const BASE = 'title: Team goals\nkind: { prefix: TG, name: Team goals, base: goal, labels: [{ name: team, type: text }] }\nviews: []\n';
    const { t, owner, save } = await seeded(BASE);
    // A space keeps one goal kind (VAN-3103), so the kind built on TG lives in a space of its own.
    const ws = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'My goals space' }) })).body as { slug: string }).slug;
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: 'title: My goals\nkind: { prefix: MG, name: My goals, base: TG }\nviews: []\n' }) })).status).toBe(201);
    await put(t.ctx, owner.principal, { kind: 'MG', title: 'Learn Go', labels: { team: 'platform', year: 2027 } }, 'p1');
    const dropped = BASE.replace(', labels: [{ name: team, type: text }]', '');
    const refused = await save(dropped);
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('kind my-goals-space/my-goals has 1 item(s) holding label team (MG-1)');
    expect((await save(dropped.replace('base: goal }', 'base: goal, relabel: { team: drop } }'))).status).toBe(200);
    expect((await findItem(t.ctx, owner.principal, 'MG-1')).item.labels).toEqual({ year: 2027 });
  });
});
