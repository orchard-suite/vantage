/** The base work kind for agentic engineering (VAN-3071): its lifecycle, what binds a kind built on it, the facts the hub works out, and moving a kind in use onto it. */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { headVersionOf, world } from '../testing.ts';
import type { Db } from '../db/db.ts';
import { createAgent } from '../auth/agents.ts';
import { HttpError } from '../http.ts';
import { kindOutline } from '../text/items.ts';
import { findItem } from './access.ts';
import { actsOf } from './gate.ts';
import { isInbox } from './triage-states.ts';
import { kindOf, shippedDef } from './kinds.ts';
import { find, history } from './read.ts';
import { claim } from './work.ts';
import { tick } from './tick.ts';
import { runQuery } from './query-read.ts';
import { hold, link, move, put, release } from './write.ts';
import { takeOnFiled } from './took-on.ts';
import { SHAPED } from './footing-kit.ts';
import { startView } from '../web/item-start.ts';

const kind = (yaml: string) => kindOf(parseDocumentText(yaml).document!)!;
const on = (block: string, view = '') => `title: Team work\nkind:\n  prefix: TW\n  name: Team work\n  base: agentic-work\n${block}views:${view ? `\n${view}` : ' []\n'}`;
const base = shippedDef('agentic-work');

/** The base's own lifecycle as a kind's own view, with each line changed by `edit`. */
function drawn(edit: (line: string) => string | null = (l) => l): string {
  const states = base.states.map((s) => `      - { id: ${s.id}, text: ${s.text}, class: ${s.class}${s.evidence ? `, evidence: [${s.evidence.map((e) => JSON.stringify(e)).join(', ')}]` : ''} }`);
  const moves = base.moves.map((m) => `      - { from: ${m.from}, to: ${m.to}, label: ${m.label}, who: [${(m.who ?? []).join(', ')}]${m.needs ? `, needs: [${m.needs.map((n) => `'${n}'`).join(', ')}]` : ''}${m.approval ? ', approval: true' : ''}${m.self_approve ? ', self_approve: true' : ''}${m.people ? ', people: true' : ''}${m.independent ? ', independent: true' : ''}${m.step ? `, step: ${m.step}` : ''} }`);
  const lines = [...states.map((l) => `S${l}`), ...moves.map((l) => `M${l}`)].map(edit).filter((l): l is string => l !== null);
  return `  - id: flow\n    kind: lifecycle\n    title: How team work moves\n    states:\n${lines.filter((l) => l.startsWith('S')).map((l) => l.slice(1)).join('\n')}\n    moves:\n${lines.filter((l) => l.startsWith('M')).map((l) => l.slice(1)).join('\n')}\n`;
}

describe('the shipped base for agentic engineering', () => {
  test('draws triage through done, with the gates and proof moves the workflow needs', () => {
    expect(base.states.map((s) => `${s.id}:${s.class}`)).toEqual(['triage:not-started', 'shaping:not-started', 'ready:not-started', 'building:in-progress', 'verifying:in-progress', 'shipping:in-progress', 'releasing:in-progress', 'done:done', 'declined:parked', 'duplicate:parked', 'aside:not-started']);
    const into = (to: string) => base.moves.filter((m) => m.to === to);
    // Off the shelf, the gate sends work back only to the state it left, so bringing it back to Ready skips no approval.
    expect(into('ready').filter((m) => !(m.who ?? []).includes('proof') && m.from !== 'aside').every((m) => m.approval && m.step === 'plan' && !m.people && m.self_approve === undefined)).toBe(true);
    // Building nobody is on goes back to Ready by proof (VAN-3136).
    expect(into('ready').filter((m) => (m.who ?? []).includes('proof')).map((m) => `${m.from}:${m.label}`)).toEqual(['building:work stops']);
    // The check is a step its space sets, proof by default, and nobody asks for it with a line unticked (VAN-3135).
    expect(into('shipping').every((m) => m.step === 'check' && !m.independent && !m.people)).toBe(true);
    expect(into('verifying').every((m) => m.needs?.includes('ticked'))).toBe(true);
    expect(into('releasing').every((m) => m.who?.join() === 'proof')).toBe(true);
    expect(into('done').every((m) => m.who?.join() === 'proof')).toBe(true);
    expect(base.binding).toBe(true);
    expect(base.staleDays).toBe(14);
    expect(base.root).toBe('work-item');
    expect(base.labels.map((l) => l.name)).toEqual(['type', 'feature', 'domain', 'due', 'size', 'priority', 'shelf', 'start']);
    expect(isInbox(base, 'triage')).toBe(true);
  });

  test('a kind built on it with nothing of its own follows it', () => {
    const k = kind(on(''));
    expect(k.states).toEqual(base.states);
    expect(k.binding).toBe(true);
    expect(k.drawnIn).toEqual({ view: 'lifecycle', shipped: 'agentic-work' });
  });

  test('a kind may leave out releasing and rename a state, joining shipping to done by proof', () => {
    const k = kind(on('  lifecycle: flow\n', drawn((l) => (l.includes('id: releasing') || l.includes('to: releasing') || l.includes('from: releasing') ? null : l.replace('text: Building', 'text: In progress'))).replace('    moves:\n', '    moves:\n      - { from: shipping, to: done, label: live, who: [proof] }\n')));
    expect(k.states.map((s) => s.id)).not.toContain('releasing');
    expect(k.states.find((s) => s.id === 'building')?.text).toBe('In progress');
  });

  test('the hub refuses a kind built on it that drops a gate, a state, a class, or a proof move', () => {
    const refused = (edit: (l: string) => string | null, extra = '') => () => kind(on('  lifecycle: flow\n', drawn(edit).replace('    moves:\n', `    moves:\n${extra}`)));
    expect(refused((l) => l.replace(', approval: true', ''))).toThrow('its move from shaping to ready drops approval: true');
    expect(refused((l) => l.replace(', step: check', ''))).toThrow('its move from verifying to shipping drops step: check');
    expect(refused((l) => l.replace(', step: plan', ''))).toThrow('its move from shaping to ready drops step: plan');
    expect(refused((l) => l, '      - { from: building, to: done, label: skip, who: [holder] }\n')).toThrow('its move from building to done, a state the base enters only through who: [proof], drops who: [proof]');
    expect(refused((l) => l, '      - { from: building, to: shipping, label: skip, who: [holder] }\n')).toThrow('drops step: check');
    expect(refused((l) => (l.includes('verifying') ? null : l))).toThrow('it leaves out state verifying, which is not optional');
    expect(refused((l) => l.replace('id: ready, text: Ready, class: not-started', 'id: ready, text: Ready, class: in-progress'))).toThrow('its state ready is in-progress');
    expect(refused((l) => (l.includes('id: releasing') || l.includes('to: releasing') || l.includes('from: releasing') ? null : l), '      - { from: verifying, to: done, label: live, who: [proof] }\n')).toThrow('it leaves out releasing and draws no proof move from shipping to done in its place');
    expect(refused((l) => l.replace('from: shipping, to: releasing, label: released, who: [proof]', 'from: shipping, to: releasing, label: released, who: [proof, holder]'))).toThrow("is the hub's on proof, and names holder too");
  });

  test('sorting what arrives in its inbox is triage under a standing delegation, and starting work is not', () => {
    const item = { holders: [] } as never;
    expect(actsOf(base, item, { type: 'moved', from: 'triage', to: 'shaping', class: 'not-started' }, { userId: 'u' })).toEqual(['triage']);
    expect(actsOf(base, item, { type: 'moved', from: 'triage', to: 'declined', class: 'parked', note: 'no' }, { userId: 'u' })).toEqual(['triage']);
    // The plan's approval is a step: its level, at the gate, said who makes it (VAN-3135).
    expect(actsOf(base, item, { type: 'moved', from: 'shaping', to: 'ready', class: 'not-started' }, { userId: 'u' })).toEqual(['work']);
    expect(actsOf(shippedDef('work-item'), item, { type: 'moved', from: 'open', to: 'dropped', class: 'parked', note: 'no' }, { userId: 'u' })).toEqual(['close']);
  });

  test('a restate map names only states the lifecycle no longer draws, each to one it does', () => {
    expect(() => kind(on('  restate: { triage: shaping }\n'))).toThrow('restates triage, which its lifecycle still draws');
    expect(() => kind(on('  restate: { open: nowhere }\n'))).toThrow('restates open to nowhere, which its lifecycle does not draw');
    expect(kind(on('  restate: { open: triage }\n')).restate).toEqual({ open: 'triage' });
  });
});

const TEAM = `title: Team work
kind: { prefix: TW, name: Team work, base: agentic-work }
views: []
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** The owner's space holds one kind; a builder and a checker write it, and the owner has an agent on a laptop. */
const spaces = new Map<string, ReturnType<typeof space>>();
function space(yaml: string) {
  return world(async (t) => {
    const owner = await t.bearer('author');
    const builder = await t.bearer('builder');
    const checker = await t.bearer('checker');
    const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    for (const [i, who] of [builder, checker].entries()) await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g${i}', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [who.principal.userId, ws]);
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    const row = await createAgent(t.ctx.db, { orgId: owner.principal.orgId, userId: owner.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    return { ws, owner, builder, checker, agentId: row.id };
  });
}

async function seeded(yaml = TEAM) {
  if (!spaces.has(yaml)) spaces.set(yaml, space(yaml));
  const t = await spaces.get(yaml)!();
  const { ws, owner, builder, checker, agentId } = t.made;
  const ownersAgent = { ...owner.principal, agent: { id: agentId, label: 'vantage on laptop-1' } };
  return { t, ws, owner, builder, checker, ownersAgent };
}

describe('an item on the base, end to end', () => {
  test('the owner\'s agent in their session approves the plan, a builder asks for the check only with every line ticked, and proof passes it (VAN-3135)', async () => {
    const { t, owner, builder, checker, ownersAgent } = await seeded();
    await put(t.ctx, owner.principal, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: `${SHAPED}- The cache empties on a price change.\n` }, 'p1');
    await move(t.ctx, ownersAgent, 'AUTH-1', { to: 'shaping' }, 'm1');
    // A background run with no standing delegation never approves; the agent in its person's session does.
    expect((await refusal(move(t.ctx, { ...ownersAgent, background: { kind: 'routine', ref: 'r1' } }, 'AUTH-1', { to: 'ready' }, 'm2'))).message).toContain('a background run never approves AUTH-1');
    expect((await move(t.ctx, ownersAgent, 'AUTH-1', { to: 'ready' }, 'm3')).line).toContain('ready');
    await move(t.ctx, builder.principal, 'AUTH-1', { to: 'building' }, 'm4');
    await claim(t.ctx, builder.principal, 'AUTH-1', undefined, 'c1');
    // The check waits on every line ticked with evidence; the refusal names the lines.
    await tick(t.ctx, builder.principal, 'AUTH-1', { criterion: 1, check: 'bun test prices: 4 pass' }, 't1');
    const short = await refusal(move(t.ctx, builder.principal, 'AUTH-1', { to: 'verifying', note: 'Built.' }, 'm5'));
    expect(short.message).toContain('every line of its Done when ticked with its evidence first (VAN-3135); not yet: 2. The cache empties on a price change.');
    // Nobody presses the check: a person is refused, and proof passes it once every line is met.
    expect((await refusal(move(t.ctx, checker.principal, 'AUTH-1', { to: 'shipping', note: 'Looks good.' }, 'm7'))).message).toContain('AUTH-1');
    await tick(t.ctx, builder.principal, 'AUTH-1', { criterion: 2, check: 'bun test cache: 2 pass' }, 't2');
    expect((await findItem(t.ctx, owner.principal, 'AUTH-1')).item.state).toBe('shipping');
  });

  test('where a space has a second agent check, an agent that never held the item passes it, even for the same person; at person, a person does', async () => {
    const { t, ws, owner, builder, checker } = await seeded();
    expect((await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ settings: { steps: { check: 'agent' } } }) })).status).toBe(200);
    expect((await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: builder.headers, body: JSON.stringify({ settings: { steps: { check: 'proof' } } }) })).status).toBe(403);
    await put(t.ctx, owner.principal, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: SHAPED }, 'p1');
    for (const [i, to] of ['shaping', 'ready'].entries()) await move(t.ctx, owner.principal, 'AUTH-1', { to }, `m${i}`);
    const agentOf = async (p: typeof builder.principal, host: string) => ({ ...p, agent: { id: (await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host })).id, label: `vantage on ${host}` } });
    const building = await agentOf(builder.principal, 'laptop-2');
    await move(t.ctx, building, 'AUTH-1', { to: 'building' }, 'm2');
    await claim(t.ctx, building, 'AUTH-1', undefined, 'c1');
    await tick(t.ctx, building, 'AUTH-1', { criterion: 1, check: 'bun test prices: 4 pass' }, 't1');
    await move(t.ctx, building, 'AUTH-1', { to: 'verifying', note: 'Built; tests pass.' }, 'm3');
    expect((await findItem(t.ctx, owner.principal, 'AUTH-1')).item.state).toBe('verifying');
    await release(t.ctx, building, 'AUTH-1', undefined, 'x1');
    expect((await refusal(move(t.ctx, building, 'AUTH-1', { to: 'shipping', note: 'Mine looks good.' }, 'm4'))).message).toContain('an agent that held AUTH-1 never checks it');
    expect((await refusal(move(t.ctx, checker.principal, 'AUTH-1', { to: 'shipping', note: 'Checked.' }, 'm5'))).message).toContain('never a person');
    // A second agent of the same person, that never held it, checks it.
    const second = await agentOf(builder.principal, 'laptop-3');
    expect((await move(t.ctx, second, 'AUTH-1', { to: 'shipping', note: 'Read the diff and ran the tests.' }, 'm6')).line).toContain('shipping');
    // At person, an agent is refused, and a person who did not work it passes it.
    expect((await t.json(`/api/v1/workspaces/${ws}`, { method: 'PATCH', headers: owner.headers, body: JSON.stringify({ settings: { steps: { check: 'person' } } }) })).status).toBe(200);
    await put(t.ctx, owner.principal, { kind: 'TW', title: 'Cache the stock', owner: 'me', labels: { size: 'small' }, body: SHAPED }, 'p2');
    for (const [i, to] of ['shaping', 'ready', 'building'].entries()) await move(t.ctx, owner.principal, 'AUTH-2', { to }, `n${i}`);
    await tick(t.ctx, owner.principal, 'AUTH-2', { criterion: 1, check: 'bun test stock: 2 pass' }, 't2');
    await move(t.ctx, owner.principal, 'AUTH-2', { to: 'verifying', note: 'Built.' }, 'n3');
    const third = await agentOf(checker.principal, 'laptop-4');
    expect((await refusal(move(t.ctx, third, 'AUTH-2', { to: 'shipping', note: 'Fine.' }, 'n4'))).message).toContain('for people only');
    expect((await move(t.ctx, checker.principal, 'AUTH-2', { to: 'shipping', note: 'Checked against the spec.' }, 'n5')).line).toContain('shipping');
  });

  test('backlog, stale, and blocked are worked out, as filters and outline parts, and blocked work names the work to start first', async () => {
    const { t, ws, owner } = await seeded();
    for (const [i, title] of ['Approved, in no plan', 'Approved, in a plan', 'Waits on the first', 'Quiet for weeks'].entries()) await put(t.ctx, owner.principal, { kind: 'TW', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${i}`);
    for (const key of ['AUTH-1', 'AUTH-2']) {
      await move(t.ctx, owner.principal, key, { to: 'ready' }, `r${key}`);
    }
    const sprint = (await put(t.ctx, owner.principal, { kind: `${ws}/plans`, title: 'Sprint 1' }, 'sprint')).key;
    await put(t.ctx, owner.principal, { item: 'AUTH-2', plan: sprint }, 'h2');
    await link(t.ctx, owner.principal, 'AUTH-3', { rel: 'waits-on', target: 'AUTH-1' }, 'l3');
    await t.ctx.db.query("update items set updated_at = now() - interval '20 days', active_at = now() - interval '20 days' where key = 'AUTH-4'");
    const keys = async (fact: 'backlog' | 'quiet' | 'blocked') => (await find(t.ctx, owner.principal, { kinds: ['TW'], fact })).rows.map((r) => r.key);
    expect(await keys('backlog')).toEqual(['AUTH-1']);
    expect(await keys('blocked')).toEqual(['AUTH-3']);
    expect(await keys('quiet')).toEqual(['AUTH-4']);
    const outline = await kindOutline(t.ctx, owner.principal, 'TW', undefined);
    expect(outline).toContain('1 backlog (author/work/team-work#backlog: in ready, in no plan, not started, and toward no milestone)');
    expect(outline).toContain('1 quiet (author/work/team-work#quiet: open with no activity for 14 days)');
    expect(await kindOutline(t.ctx, owner.principal, 'TW', 'blocked')).toContain('AUTH-3');
    expect((await runQuery(t.ctx, owner.principal, 'kind: TW is: blocked')).rows.map((r) => r.key)).toEqual(['AUTH-3']);
    expect((await runQuery(t.ctx, owner.principal, 'kind: TW -is: quiet -is: blocked')).rows.map((r) => r.key).sort()).toEqual(['AUTH-1', 'AUTH-2']);
    const api = await t.json('/api/v1/items?kind=TW&fact=blocked', { headers: owner.headers });
    expect(api.body['total']).toBe(1);
    expect((await t.json('/api/v1/items?fact=late', { headers: owner.headers })).status).toBe(400);
    // Its page never says nothing stops it: the work it waits on is a step before its start, its owner's to take (VAN-0024).
    const start = await startView(t.ctx, owner.principal, await findItem(t.ctx, owner.principal, 'AUTH-3'));
    expect(start).toMatchObject({ head: 'Waits on 1 thing first', ready: false, steps: [{ yours: true, key: 'AUTH-1', start: { key: 'AUTH-1' }, open: { label: 'Open AUTH-1' } }] });
  });

  test('work its team files starts past the inbox, the sweep moves on only team work that sat in one and never moved, once, and one rule says where each row stands (VAN-3214, VAN-5084)', async () => {
    const { t, owner } = await seeded();
    const file = async (title: string, o: object = {}) => (await put(t.ctx, owner.principal, { kind: 'TW', title, owner: 'me', ...o }, title)).key;
    const shaped = { labels: { size: 'small' }, body: SHAPED };
    const [bare, go, waits, old, asked] = [await file('Not shaped yet'), await file('Approved', shaped), await file('Waits on the approved one', shaped), await file('Filed before the rule'), await file('Asked from outside')];
    const stateOf = async (key: string) => (await findItem(t.ctx, owner.principal, key)).item.state;
    expect(await stateOf(bare)).toBe('shaping');
    for (const key of [go, waits]) await move(t.ctx, owner.principal, key, { to: 'ready' }, `r${key}`);
    await link(t.ctx, owner.principal, waits, { rel: 'waits-on', target: go }, 'w1');
    // Two rows as a hub from before the rule holds them: in the inbox, one filed by the team and one asked by someone outside it.
    const outsider = await t.bearer('visitor');
    await t.ctx.db.query("update item_rows set state = 'triage' where key = any($1::text[])", [[old, asked]]);
    await t.ctx.db.query('update item_rows set asker_id = $2 where key = $1', [asked, outsider.principal.userId]);
    const stands = async (start: string) => (await runQuery(t.ctx, owner.principal, `kind: TW start: ${start}`)).rows.map((r) => r.key).sort();
    expect(await stands('incoming')).toEqual([asked]);
    expect(await takeOnFiled(t.ctx.db)).toBe(1);
    // A sweep with nothing left to move locks no item, so a release never holds every row (VANW-6462).
    const locks: string[] = [];
    const watched = (db: Db): Db => new Proxy(db, { get: (d, k) => (k === 'query' ? (text: string, p?: readonly unknown[]) => (/for update/i.test(text) && locks.push(text), d.query(text, p)) : k === 'transaction' ? <T>(fn: (tx: Db) => Promise<T>) => d.transaction((tx) => fn(watched(tx))) : Reflect.get(d, k)) });
    expect([await takeOnFiled(watched(t.ctx.db)), locks]).toEqual([0, []]);
    expect([await stateOf(old), await stateOf(asked)]).toEqual(['shaping', 'triage']);
    expect((await history(t.ctx, await findItem(t.ctx, owner.principal, old))).lines.join('\n')).toContain('Its own team filed it');
    // Ready is only what can start now: an unapproved design and a wait are both in the way.
    expect([await stands('ready'), await stands('blocked'), await stands('incoming')]).toEqual([[go], [bare, old, waits].sort(), [asked]]);
  });
});

const OLD = `title: Team work
kind: { prefix: TW, name: Team work, base: work-item }
views: []
`;

describe('moving a kind in use onto the base', () => {
  test('one save with a restate map moves every item, keeps its history, and a save without one is refused', async () => {
    const { t, ws, owner } = await seeded(OLD);
    // In review with a line still open, so the check holds it there (VAN-3152).
    for (const [i, title] of ['Open', 'Doing', 'In review', 'Dropped'].entries()) await put(t.ctx, owner.principal, { kind: 'TW', title, ...(i === 2 ? { body: '## Done when\n\n- A second look agrees.\n' } : {}) }, `p${i}`);
    await move(t.ctx, owner.principal, 'AUTH-2', { to: 'doing' }, 'm2');
    await move(t.ctx, owner.principal, 'AUTH-3', { to: 'doing' }, 'm3a');
    await hold(t.ctx, owner.principal, 'AUTH-3', undefined, 'h3');
    await move(t.ctx, owner.principal, 'AUTH-3', { to: 'review', note: 'Ready for a look.' }, 'm3b');
    await move(t.ctx, owner.principal, 'AUTH-4', { to: 'dropped', note: 'Not needed.' }, 'm4');
    const slug = (await t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.id = (select kind_id from key_codes where code = 'TW')"))[0]!.slug;
    const save = async (yaml: string) => t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws, slug) }) });
    const stranded = await save(OLD.replace('base: work-item', 'base: agentic-work'));
    expect(stranded.status).toBe(400);
    expect(JSON.stringify(stranded.body)).toContain('name the state each takes under kind.restate');
    const before = (await findItem(t.ctx, owner.principal, 'AUTH-3')).item.events;
    const moved = await save(OLD.replace('base: work-item }', 'base: agentic-work, restate: { open: triage, doing: building, review: verifying, waiting: building, dropped: declined } }'));
    expect(moved.status).toBe(200);
    const states = (await find(t.ctx, owner.principal, { kinds: ['TW'] })).rows.map((r) => `${r.key}:${r.state}`).sort();
    expect(states).toEqual(['AUTH-1:triage', 'AUTH-2:building', 'AUTH-3:verifying', 'AUTH-4:declined']);
    const f = await findItem(t.ctx, owner.principal, 'AUTH-3');
    expect(f.item.events).toBe(before + 1);
    const lines = (await history(t.ctx, f)).lines.join('\n');
    expect(lines).toContain('updated it after its steps changed, now verifying');
    expect(lines).toContain('moved it from doing to review');
  });
});
