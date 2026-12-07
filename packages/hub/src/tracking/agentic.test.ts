/** The base work kind for agentic engineering (VAN-3071): its lifecycle, what binds a kind built on it, the facts the hub works out, and moving a kind in use onto it. */
import { afterEach, describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { testApp, headVersionOf, workPage, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { HttpError } from '../http.ts';
import { kindOutline } from '../text/items.ts';
import { findItem } from './access.ts';
import { actsOf, isInbox } from './gate.ts';
import { kindOf, shippedDef } from './kinds.ts';
import { find, history } from './read.ts';
import { claim } from './work.ts';
import { runQuery } from './query-read.ts';
import { hold, link, move, put, release } from './write.ts';
import { SHAPED } from './footing-kit.ts';

const kind = (yaml: string) => kindOf(parseDocumentText(yaml).document!)!;
const on = (block: string, view = '') => `title: Team work\nkind:\n  prefix: TW\n  name: Team work\n  base: agentic-work\n${block}views:${view ? `\n${view}` : ' []\n'}`;
const base = shippedDef('agentic-work');

/** The base's own lifecycle as a kind's own view, with each line changed by `edit`. */
function drawn(edit: (line: string) => string | null = (l) => l): string {
  const states = base.states.map((s) => `      - { id: ${s.id}, text: ${s.text}, class: ${s.class}${s.evidence ? `, evidence: [${s.evidence.map((e) => JSON.stringify(e)).join(', ')}]` : ''} }`);
  const moves = base.moves.map((m) => `      - { from: ${m.from}, to: ${m.to}, label: ${m.label}, who: [${(m.who ?? []).join(', ')}]${m.needs ? `, needs: [${m.needs.map((n) => `'${n}'`).join(', ')}]` : ''}${m.approval ? ', approval: true' : ''}${m.self_approve ? ', self_approve: true' : ''}${m.people ? ', people: true' : ''}${m.independent ? ', independent: true' : ''} }`);
  const lines = [...states.map((l) => `S${l}`), ...moves.map((l) => `M${l}`)].map(edit).filter((l): l is string => l !== null);
  return `  - id: flow\n    kind: lifecycle\n    title: How team work moves\n    states:\n${lines.filter((l) => l.startsWith('S')).map((l) => l.slice(1)).join('\n')}\n    moves:\n${lines.filter((l) => l.startsWith('M')).map((l) => l.slice(1)).join('\n')}\n`;
}

describe('the shipped base for agentic engineering', () => {
  test('draws triage through done, with the gates and proof moves the workflow needs', () => {
    expect(base.states.map((s) => `${s.id}:${s.class}`)).toEqual(['triage:not-started', 'shaping:not-started', 'ready:not-started', 'building:in-progress', 'verifying:in-progress', 'shipping:in-progress', 'releasing:in-progress', 'done:done', 'declined:parked', 'duplicate:parked']);
    const into = (to: string) => base.moves.filter((m) => m.to === to);
    expect(into('ready').every((m) => m.approval && !m.people && m.self_approve === undefined)).toBe(true);
    expect(into('shipping').every((m) => m.independent)).toBe(true);
    expect(into('releasing').every((m) => m.who?.join() === 'proof')).toBe(true);
    expect(into('done').every((m) => m.who?.join() === 'proof')).toBe(true);
    expect(base.binding).toBe(true);
    expect(base.staleDays).toBe(14);
    expect(base.root).toBe('work-item');
    expect(base.labels.map((l) => l.name)).toEqual(['due', 'size', 'horizon']);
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
    expect(refused((l) => l.replace(', independent: true', ''))).toThrow('its move from verifying to shipping drops independent: true');
    expect(refused((l) => l, '      - { from: building, to: done, label: skip, who: [holder] }\n')).toThrow('its move from building to done, a state the base enters only through who: [proof], drops who: [proof]');
    expect(refused((l) => l, '      - { from: building, to: shipping, label: skip, who: [holder] }\n')).toThrow('drops independent: true');
    expect(refused((l) => (l.includes('verifying') ? null : l))).toThrow('it leaves out state verifying, which is not optional');
    expect(refused((l) => l.replace('id: ready, text: Ready, class: not-started', 'id: ready, text: Ready, class: in-progress'))).toThrow('its state ready is in-progress');
    expect(refused((l) => (l.includes('id: releasing') || l.includes('to: releasing') || l.includes('from: releasing') ? null : l), '      - { from: verifying, to: done, label: live, who: [proof] }\n')).toThrow('it leaves out releasing and draws no proof move from shipping to done in its place');
    expect(refused((l) => l.replace('from: shipping, to: releasing, label: released, who: [proof]', 'from: shipping, to: releasing, label: released, who: [proof, holder]'))).toThrow("is the hub's on proof, and names holder too");
  });

  test('sorting what arrives in its inbox is triage under a standing delegation, and starting work is not', () => {
    const item = { holders: [] } as never;
    expect(actsOf(base, item, { type: 'moved', from: 'triage', to: 'shaping', class: 'not-started' }, { userId: 'u' })).toEqual(['triage']);
    expect(actsOf(base, item, { type: 'moved', from: 'triage', to: 'declined', class: 'parked', note: 'no' }, { userId: 'u' })).toEqual(['triage']);
    expect(actsOf(base, item, { type: 'moved', from: 'shaping', to: 'ready', class: 'not-started' }, { userId: 'u' })).toEqual(['people']);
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

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded(yaml = TEAM) {
  const t = await testApp();
  opened.push(t);
  const owner = await t.bearer('author');
  const builder = await t.bearer('builder');
  const checker = await t.bearer('checker');
  const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const [i, who] of [builder, checker].entries()) await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g${i}', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [who.principal.userId, ws]);
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const row = await createAgent(t.ctx.db, { orgId: owner.principal.orgId, userId: owner.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const ownersAgent = { ...owner.principal, agent: { id: row.id, label: 'vantage on laptop-1' } };
  return { t, ws, owner, builder, checker, ownersAgent };
}

describe('an item on the base, end to end', () => {
  test('the owner\'s agent in their session approves into ready, a background run may not, no agent of the builder passes the check, and a checker who holds it at the check passes it', async () => {
    const { t, owner, builder, checker, ownersAgent } = await seeded();
    await put(t.ctx, owner.principal, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: SHAPED }, 'p1');
    await move(t.ctx, ownersAgent, 'TW-1', { to: 'shaping' }, 'm1');
    expect((await refusal(move(t.ctx, { ...ownersAgent, background: { kind: 'routine', ref: 'r1' } }, 'TW-1', { to: 'ready' }, 'm2'))).message).toContain('a background run never approves TW-1');
    expect((await move(t.ctx, ownersAgent, 'TW-1', { to: 'ready' }, 'm3')).line).toContain('ready');
    await move(t.ctx, builder.principal, 'TW-1', { to: 'building' }, 'm4');
    await claim(t.ctx, builder.principal, 'TW-1', undefined, 'c1');
    await move(t.ctx, builder.principal, 'TW-1', { to: 'verifying', note: 'Built in a worktree; tests pass.' }, 'm5');
    const row = await createAgent(t.ctx.db, { orgId: builder.principal.orgId, userId: builder.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-2' });
    const buildersAgent = { ...builder.principal, agent: { id: row.id, label: 'vantage on laptop-2' } };
    expect((await refusal(move(t.ctx, buildersAgent, 'TW-1', { to: 'shipping', note: 'Looks good to me.' }, 'm6'))).message).toContain('an agent never reviews work its person or their agents did');
    await release(t.ctx, builder.principal, 'TW-1', undefined, 'x1');
    await claim(t.ctx, checker.principal, 'TW-1', undefined, 'c2');
    expect((await move(t.ctx, checker.principal, 'TW-1', { to: 'shipping', note: 'Checked against the spec.' }, 'm7')).line).toContain('shipping');
    expect((await findItem(t.ctx, owner.principal, 'TW-1')).item.workedIn).toEqual({ [builder.principal.userId]: 'building', [checker.principal.userId]: 'verifying' });
  });

  test('backlog, stale, and blocked are worked out, as filters and outline parts', async () => {
    const { t, ws, owner } = await seeded();
    for (const [i, title] of ['Approved, no horizon', 'Approved, for now', 'Waits on the first', 'Quiet for weeks'].entries()) await put(t.ctx, owner.principal, { kind: 'TW', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${i}`);
    for (const key of ['TW-1', 'TW-2']) {
      await move(t.ctx, owner.principal, key, { to: 'shaping' }, `s${key}`);
      await move(t.ctx, owner.principal, key, { to: 'ready' }, `r${key}`);
    }
    await put(t.ctx, owner.principal, { item: 'TW-2', labels: { horizon: 'now' } }, 'h2');
    await link(t.ctx, owner.principal, 'TW-3', { rel: 'waits-on', target: 'TW-1' }, 'l3');
    await t.ctx.db.query("update items set updated_at = now() - interval '20 days' where key = 'TW-4'");
    const keys = async (fact: 'backlog' | 'quiet' | 'blocked') => (await find(t.ctx, owner.principal, { kinds: ['TW'], fact })).rows.map((r) => r.key);
    expect(await keys('backlog')).toEqual(['TW-1']);
    expect(await keys('blocked')).toEqual(['TW-3']);
    expect(await keys('quiet')).toEqual(['TW-4']);
    const outline = await kindOutline(t.ctx, owner.principal, 'TW', undefined);
    expect(outline).toContain('1 backlog (TW#backlog: in ready with no horizon and no milestone)');
    expect(outline).toContain('1 quiet (TW#quiet: open with no event for 14 days)');
    expect(await kindOutline(t.ctx, owner.principal, 'TW', 'blocked')).toContain('TW-3');
    const tab = await workPage(t, `/w/${ws}?tab=work&kind=TW&look=list&fact=backlog`, owner.headers);
    expect(tab.facts.find((f) => f.text === '1 backlog')?.on).toBe(true);
    expect(tab.list?.source.rows.map((r) => r.key)).toEqual(['TW-1']);
    expect((await runQuery(t.ctx, owner.principal, 'kind: TW is: blocked')).rows.map((r) => r.key)).toEqual(['TW-3']);
    expect((await runQuery(t.ctx, owner.principal, 'kind: TW -is: quiet -is: blocked')).rows.map((r) => r.key).sort()).toEqual(['TW-1', 'TW-2']);
    const api = await t.json('/api/v1/items?kind=TW&fact=blocked', { headers: owner.headers });
    expect(api.body['total']).toBe(1);
    expect((await t.json('/api/v1/items?fact=late', { headers: owner.headers })).status).toBe(400);
  });
});

const OLD = `title: Team work
kind: { prefix: TW, name: Team work, base: work-item }
views: []
`;

describe('moving a kind in use onto the base', () => {
  test('one save with a restate map moves every item, keeps its history, and a save without one is refused', async () => {
    const { t, ws, owner } = await seeded(OLD);
    for (const [i, title] of ['Open', 'Doing', 'In review', 'Dropped'].entries()) await put(t.ctx, owner.principal, { kind: 'TW', title }, `p${i}`);
    await move(t.ctx, owner.principal, 'TW-2', { to: 'doing' }, 'm2');
    await move(t.ctx, owner.principal, 'TW-3', { to: 'doing' }, 'm3a');
    await hold(t.ctx, owner.principal, 'TW-3', undefined, 'h3');
    await move(t.ctx, owner.principal, 'TW-3', { to: 'review', note: 'Ready for a look.' }, 'm3b');
    await move(t.ctx, owner.principal, 'TW-4', { to: 'dropped', note: 'Not needed.' }, 'm4');
    const slug = (await t.ctx.db.query<{ slug: string }>("select d.slug from documents d join item_kinds k on k.document_id = d.id where k.prefix = 'TW'"))[0]!.slug;
    const save = async (yaml: string) => t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws, slug) }) });
    const stranded = await save(OLD.replace('base: work-item', 'base: agentic-work'));
    expect(stranded.status).toBe(400);
    expect(JSON.stringify(stranded.body)).toContain('name the state each takes under kind.restate');
    const before = (await findItem(t.ctx, owner.principal, 'TW-3')).item.events;
    const moved = await save(OLD.replace('base: work-item }', 'base: agentic-work, restate: { open: triage, doing: building, review: verifying, waiting: building, dropped: declined } }'));
    expect(moved.status).toBe(200);
    const states = (await find(t.ctx, owner.principal, { kinds: ['TW'] })).rows.map((r) => `${r.key}:${r.state}`).sort();
    expect(states).toEqual(['TW-1:triage', 'TW-2:building', 'TW-3:verifying', 'TW-4:declined']);
    const f = await findItem(t.ctx, owner.principal, 'TW-3');
    expect(f.item.events).toBe(before + 1);
    const lines = (await history(t.ctx, f)).lines.join('\n');
    expect(lines).toContain('updated it after its steps changed, now verifying');
    expect(lines).toContain('moved it from doing to review');
  });
});
