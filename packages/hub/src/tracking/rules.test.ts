/** A kind's rules (VAN-3176): an item event, a time, or a press runs their plain acts through the one gate, each act is on the item's history as the rule, and a rule that fails again and again stops. */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { unusedSetup } from '../setup/unused.ts';
import { findItem } from './access.ts';
import { filingOf } from './came-in.ts';
import { people } from './item-turn.ts';
import { kindNamed } from './kinds.ts';
import { pressRule, restartRule, rulePass, runScheduled } from './rule-pass.ts';
import { RULE_DEPTH, RULE_FAILURES } from './rule-run.ts';
import { link, move, note, put } from './write.ts';

const RULES = `
    - { id: close-parent, name: Close the parent when every part is done, when: { on: moved, to: done }, do: [{ on: parent, parts: 'state: done', move: done, note: '{key} was the last part.' }] }
    - { id: take-urgent, name: Urgent work goes to its asker, when: { on: created }, if: 'label: size=L', do: [{ owner: asker }, { set: { check_by: '{today+3}' } }, { tell: { who: leads, say: '{title} is large' } }] }
    - { id: hand-over, name: Hand it over, when: { press: Hand over }, if: 'state: review', do: [{ file: { title: 'Check {title}', set: { size: S }, link: relates } }, { note: Handed over by a press }] }
    - { id: sweep, name: Drop what nobody sized, when: { at: '0 9 * * 1', find: 'state: open label: size=' }, do: [{ move: dropped }] }`;
const kind = (rules: string): string => `title: Shop work
kind:
  prefix: SHOP
  name: Shop work
  lifecycle: flow
  parts: [shop-work]
  labels: [{ name: size, type: choice, choices: [S, M, L] }, { name: check_by, type: date }]${rules ? `\n  rules:${rules}` : ''}
views:
  - id: flow
    kind: lifecycle
    title: How shop work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: review, text: In review, class: in-progress }
      - { id: done, text: Done, class: done }
      - { id: dropped, text: Dropped, class: parked }
    moves:
      - { from: open, to: review, label: start, who: [author] }
      - { from: review, to: open, label: back, who: [author] }
      - { from: review, to: done, label: finish, who: [author] }
      - { from: open, to: done, label: finish, who: [author] }
      - { from: open, to: dropped, label: drop, who: [author] }
      - { from: review, to: dropped, label: expire, who: [rule] }
`;

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  const made = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: kind(RULES) }) });
  if (made.status !== 201) throw new Error(JSON.stringify(made.body));
  return { ada: { headers: ada.headers, principal: ada.principal }, ws: { slug: ws.slug, id: ws.id } };
});

async function seeded(rules?: string) {
  const t = await shop();
  const { ada, ws } = t.made;
  const p = ada.principal;
  const save = async (yaml: string) => t.json(`/api/v1/workspaces/${ws.slug}/documents/shop-work`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws.slug, 'shop-work') }) });
  if (rules !== undefined) expect((await save(kind(rules))).body['error']).toBeUndefined();
  const k = (await kindNamed(t.ctx.db, p.orgId, `${ws.slug}/shop-work`))!;
  const file = async (title: string, more: object = {}) => (await put(t.ctx, p, { kind: k.address, title, ...more }, undefined)).key;
  const item = async (key: string) => (await t.ctx.db.query<{ state: string; owner_id: string | null; labels: Record<string, unknown> }>('select state, owner_id, labels from items where key = $1', [key]))[0]!;
  /** What rules did to an item, as its history says it: the event, and the rule by its name. */
  const byRules = async (key: string) => {
    const rows = await t.ctx.db.query<{ type: string; actor_id: string; actor_kind: string }>("select e.type, e.actor_id, e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = $1 and e.actor_id like 'rule:%' order by e.position", [key]);
    const names = await people(t.ctx, rows.map((r) => r.actor_id));
    return rows.map((r) => `${r.actor_kind} ${r.type}: ${names.get(r.actor_id)}`);
  };
  const state = async (rule: string) => (await t.ctx.db.query<{ runs: number; failures: number; last_error: string | null; stopped_at: Date | null }>('select runs, failures, last_error, stopped_at from kind_rules where kind_id = $1 and rule_id = $2', [k.id, rule]))[0]!;
  const told = () => t.ctx.db.query<{ title: string }>("select title from notifications where kind = 'rule' order by created_at");
  return { t, p, ws, k, save, file, item, byRules, state, told, pass: () => rulePass(t.ctx, p.orgId) };
}

describe('a rule runs its acts through the gate, as the rule', () => {
  test('the last part done closes its parent, once, with the rule named on the history; an earlier part does not', async () => {
    const { t, p, file, item, byRules, state, pass } = await seeded();
    const parent = await file('Repaint the shop');
    const one = await file('Walls', { parent });
    const two = await file('Doors', { parent });
    await move(t.ctx, p, one, { to: 'done' }, undefined);
    await pass();
    expect((await item(parent)).state).toBe('open');
    await move(t.ctx, p, two, { to: 'done' }, undefined);
    await pass();
    expect((await item(parent)).state).toBe('done');
    await t.ctx.db.query('update rule_cursors set position = 0');
    await pass();
    expect(await byRules(parent)).toEqual(['app moved: Close the parent when every part is done']);
    expect((await state('close-parent')).runs).toBe(1);
  });

  test('a new item meets what must hold before a rule touches it, and its texts read the item', async () => {
    const { t, p, file, item, byRules, told, pass } = await seeded();
    const small = await file('Small job', { labels: { size: 'S' } });
    const large = await file('Large job', { labels: { size: 'L' }, owner: null });
    await pass();
    expect(await byRules(small)).toEqual([]);
    const after = await item(large);
    expect(after.owner_id).toBe(p.userId);
    expect(String(after.labels['check_by'])).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(await byRules(large)).toEqual(['assigned', 'changed', 'noted'].map((e) => `app ${e}: Urgent work goes to its asker`));
    expect(await told()).toEqual([{ title: 'Large job is large' }]);
  });

  test('a rule for the team runs on the note of a person who works there, never on the one who asked', async () => {
    const { t, p, ws, file, item, pass } = await seeded(`
    - { id: take, name: The first to answer takes it, when: { on: noted, by: team }, if: 'owner: none', do: [{ owner: actor }] }
    - { id: more, name: The asker wrote again, when: { on: noted, by: asker }, do: [{ set: { size: S } }] }`);
    const bob = await t.bearer('bob', { admin: false });
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: t.made.ada.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: bob.principal.userId }) })).status).toBeLessThan(300);
    const key = await file('The till is stuck', { owner: null });
    await note(t.ctx, p, key, 'It beeps too.', 'n1');
    await pass();
    expect(await item(key)).toMatchObject({ owner_id: null, labels: { size: 'S' } });
    await note(t.ctx, bob.principal, key, 'Turn it off and on.', 'n2');
    await pass();
    expect((await item(key)).owner_id).toBe(bob.principal.userId);
  });

  test('a time runs a rule on the items its find names, and its minute runs once', async () => {
    const { t, p, k, file, item, byRules } = await seeded();
    const bare = await file('Nobody sized this');
    const sized = await file('Sized', { labels: { size: 'S' } });
    const run = () => runScheduled(t.ctx, p.orgId, k.id, 'sweep', '2026-03-02T09:00');
    await run();
    await run();
    expect([(await item(bare)).state, (await item(sized)).state]).toEqual(['dropped', 'open']);
    expect(await byRules(bare)).toEqual(['app moved: Drop what nobody sized']);
  });

  test('a press runs a rule once for its key, says why it does not run, and files what it names', async () => {
    const { t, p, file, byRules } = await seeded();
    const key = await file('New sign', { labels: { size: 'M' } });
    await expect(pressRule(t.ctx, p, key, 'hand-over', 'a')).rejects.toThrow('it needs the item to match state: review');
    await move(t.ctx, p, key, { to: 'review' }, undefined);
    expect((await pressRule(t.ctx, p, key, 'hand-over', 'b')).acts).toBe(2);
    await pressRule(t.ctx, p, key, 'hand-over', 'b');
    const made = await t.ctx.db.query<{ key: string }>("select key from items where title = 'Check New sign'");
    expect(made).toHaveLength(1);
    expect(await byRules(made[0]!.key)).toContain('app created: Hand it over');
    const f = await findItem(t.ctx, p, made[0]!.key);
    expect((await filingOf(t.ctx, { ...f, caller: { ...f.caller, userId: 'someone-else' } }))?.how).toBe('through the rule "Hand it over"');
    expect(await byRules(key)).toEqual(['app noted: Hand it over']);
  });

  test('a move only a rule makes is refused to a person and lands from a rule', async () => {
    const { t, p, file, item } = await seeded(`
    - { id: expire, name: Expire it, when: { press: Expire }, do: [{ move: dropped }] }`);
    const key = await file('An old offer');
    await move(t.ctx, p, key, { to: 'review' }, undefined);
    await expect(move(t.ctx, p, key, { to: 'dropped' }, undefined)).rejects.toThrow('a rule alone');
    await pressRule(t.ctx, p, key, 'expire', 'a');
    expect((await item(key)).state).toBe('dropped');
  });

  test('steps inside a rule go one way for an item, and a run cut short goes on down that way though its own act changed the answer', async () => {
    const { t, p, file, item, byRules } = await seeded(`
    - { id: sort, name: Sort it, when: { press: Sort }, do: [{ if: 'state: open', do: [{ move: review }, { note: started }], else: [{ note: too late }] }] }`);
    const key = await file('Hang the sign');
    await pressRule(t.ctx, p, key, 'sort', 'a');
    await t.ctx.db.query('update rule_runs set ended_at = null');
    await pressRule(t.ctx, p, key, 'sort', 'a');
    expect((await item(key)).state).toBe('review');
    expect(await byRules(key)).toEqual(['app moved: Sort it', 'app noted: Sort it']);
    await pressRule(t.ctx, p, key, 'sort', 'b');
    expect(await byRules(key)).toHaveLength(3);
  });
});

describe('a rule is bounded', () => {
  test('two rules that undo each other stop at the depth, and a rule marked alone never starts on another', async () => {
    const { t, p, k, file, state, byRules, pass } = await seeded(`
    - { id: there, name: There, when: { on: moved, to: review }, do: [{ move: open }] }
    - { id: back, name: Back, when: { on: moved, to: open }, do: [{ move: review }] }
    - { id: hears, name: Hears people, alone: true, when: { on: moved }, do: [{ note: moved }] }`);
    const key = await file('Ping');
    await move(t.ctx, p, key, { to: 'review' }, undefined);
    for (let i = 0; i < RULE_DEPTH + 3; i++) await pass();
    const did = await byRules(key);
    expect(did.filter((l) => l.startsWith('app moved'))).toHaveLength(RULE_DEPTH);
    expect(did.filter((l) => l.includes('Hears people'))).toHaveLength(1);
    expect((await state('back')).last_error ?? (await state('there')).last_error).toContain(`${RULE_DEPTH} deep`);
    expect(k.name).toBe('Shop work');
  });

  test('a refused act stops the rest and is kept; failing again and again stops the rule and tells the leads, and turning it on starts it from now', async () => {
    const { t, p, k, file, state, told, byRules, pass } = await seeded(`
    - { id: skip, name: Skip ahead, when: { on: noted }, do: [{ move: done }, { note: never }] }`);
    const key = await file('Closed already');
    await move(t.ctx, p, key, { to: 'dropped' }, undefined);
    for (let i = 0; i < RULE_FAILURES + 1; i++) await note(t.ctx, p, key, `try ${i}`, undefined);
    await pass();
    const s = await state('skip');
    expect(s.stopped_at).not.toBeNull();
    expect(s.last_error).toContain(key);
    expect(await byRules(key)).toEqual([]);
    expect(await told()).toEqual([{ title: 'The rule "Skip ahead" stopped' }]);
    await restartRule(t.ctx.db, k.id, 'skip');
    await pass();
    expect(await state('skip')).toMatchObject({ failures: 0, stopped_at: null });
  });
});

describe('a kind keeps only rules that stand', () => {
  test('a rule that names a state or field the kind lacks is refused, and so is a save that takes one away from it', async () => {
    const { save, k } = await seeded();
    const wrong = await save(kind(`\n    - { id: a, name: A, when: { on: moved, to: shipped }, do: [{ set: { weight: 3 } }] }`));
    expect(wrong.status).toBe(400);
    for (const said of ['state shipped', 'field weight']) expect(String(wrong.body['error'])).toContain(said);
    const gone = await save(kind(RULES).replace('      - { id: review, text: In review, class: in-progress }\n', '').replace(/ {6}- \{ from: (open, to: review|review, to: \w+).*\n/g, ''));
    expect(gone.status).toBe(400);
    expect(String(gone.body['error'])).toContain('rule "Hand it over"');
    expect(k.definition.rules).toHaveLength(4);
  });

  test('a rule that never ran shows as unused setup, and one that ran does not', async () => {
    const { t, p, ws, file, pass } = await seeded();
    await file('Large', { labels: { size: 'L' } });
    await pass();
    const space = (await t.ctx.db.query<{ id: string; slug: string; settings: Record<string, unknown> }>('select id, slug, settings from workspaces where id = $1', [ws.id]))[0]!;
    const later = new Date(Date.now() + 200 * 86_400_000);
    await t.ctx.db.query("update kind_rules set last_run_at = now() + interval '199 days' where runs > 0");
    const rules = (await unusedSetup(t.ctx.db, p.orgId, space, 90, later)).lines.filter((l) => l.what === 'rule').map((l) => l.name);
    expect(rules).toEqual(['Close the parent when every part is done', 'Drop what nobody sized', 'Hand it over']);
  });
});
