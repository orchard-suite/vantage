/** A person sees their own work across workspaces, and the Work tab narrows and acts on many items (VAN-3024). */
import { describe, expect, test } from 'bun:test';
import { pageModel, personCheck, testApp, workPage } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { addDays } from './due.ts';
import { hold, link, move, put, watch } from './write.ts';
import { claim } from './work.ts';
import { ask } from './questions.ts';
import { mine } from './mine.ts';
import { find } from './read.ts';
import { stateById, statesByIds } from './store.ts';
import type { Db } from '../db/db.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
  return { t, ada, bob, ws };
}

const keys = (l: { rows: readonly { key: string }[] }): string[] => l.rows.map((r) => r.key).sort();

describe('my work', () => {
  test('lists what I own, what my agents work now, what waits on me, what I watch, and what of mine is due', async () => {
    const { t, ada, bob, ws } = await seeded();
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, ws.slug);
    const today = dayOf();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Mine, due soon', owner: 'me', labels: { due: addDays(today, 1) } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Mine, overdue', owner: 'me', labels: { due: addDays(today, -2) } }, 'p2');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Bob reviews it', owner: 'bob@example.com' }, 'p3');
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Bob asks me', owner: 'ada@example.com' }, 'p4');
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Bob keeps it', owner: 'me' }, 'p5');
    // ADA-3 waits on its owner bob to approve: ada worked it and asks for review.
    await hold(t.ctx, ada.principal, 'ADA-3', 'me', 'h3');
    await move(t.ctx, ada.principal, 'ADA-3', { to: 'doing' }, 'm3');
    await move(t.ctx, ada.principal, 'ADA-3', { to: 'review', note: 'Please look.' }, 'r3');
    // ADA-4 waits on ada, its owner, for an answer.
    await hold(t.ctx, bob.principal, 'ADA-4', 'me', 'h4');
    await move(t.ctx, bob.principal, 'ADA-4', { to: 'doing' }, 'm4');
    await ask(t.ctx, bob.principal, 'ADA-4', 'Which cache?', 'q4', { header: 'A question', why: 'The work waits on it.', words: true });
    await watch(t.ctx, ada.principal, 'ADA-5', true, 'w5');
    const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
    await put(t.ctx, ada.principal, { item: 'ADA-1', delegate: true }, 'd1');
    await claim(t.ctx, agent, 'ADA-1', 20, 'c1');

    const a = await mine(t.ctx, ada.principal);
    // ADA-4 asks ada and stays in doing, so it is hers in both lists.
    expect(keys(a.owned)).toEqual(['ADA-1', 'ADA-2', 'ADA-4']);
    expect(keys(a.running)).toEqual(['ADA-1']);
    expect(a.running.rows[0]!.run).toContain('claude-code on laptop-1 for ada@example.com');
    expect(keys(a.waiting)).toEqual(['ADA-4']);
    expect(a.waiting.why['ADA-4']).toEqual(['answer its question']);
    expect(keys(a.watched)).toEqual(['ADA-5']);
    expect(a.due.rows.map((r) => r.key)).toEqual(['ADA-2', 'ADA-1']);
    expect(a.owned.rows[0]!.workspace).toBeTruthy();

    const b = await mine(t.ctx, bob.principal);
    expect(keys(b.waiting)).toEqual(['ADA-3']);
    expect(b.waiting.why['ADA-3']).toEqual(['approve']);

    // An agent reads the same as text, and over HTTP as list=mine.
    const text = await outline(t.ctx, ada.principal, parseAddress('@me'));
    expect(text).toContain('Waits on you: reviews, questions, and moves a role of yours makes (1):');
    expect(text).toContain('ADA-4  doing  Bob asks me');
    expect(text).toContain('waits for you to answer its question');
    const r = await t.json('/api/v1/items?list=mine', { headers: bob.headers });
    expect((r.body['waiting'] as { rows: { key: string }[] }).rows.map((x) => x.key)).toEqual(['ADA-3']);
    expect((await t.json('/api/v1/items?watcher=me', { headers: ada.headers })).body['total']).toBe(1);

    // A person reads the same on the Desk: the question under Answer, with its rail place lit and the palette's command to it.
    const page = await pageModel(t, '/inbox?tab=answer', ada.headers, 'desk');
    const row = page.view.desk.rows.find((r) => r.id === 'item:ADA-4');
    expect(row?.lane).toBe('answer');
    expect(JSON.stringify(row)).toContain('Bob asks me');
    const stage = JSON.stringify((await pageModel(t, '/inbox?tab=answer&open=item:ADA-4', ada.headers, 'desk')).view.stage);
    expect(stage).toContain('"text":"Which cache?"');
    expect(stage).toContain('/api/v1/items/ADA-4/answer');
    expect(page.place).toEqual({ kind: 'inbox' });
    expect(page.view).toMatchObject({ tab: 'needs', lane: 'answer' });
  });

  test('reads what waits on a person in the same number of queries however many items name them', async () => {
    const { t, ada } = await seeded();
    const count = async (): Promise<number> => {
      let n = 0;
      const db: Db = { ...t.ctx.db, query: (text, params) => (n++, t.ctx.db.query(text, params)) };
      await mine({ ...t.ctx, db, dbRead: db }, ada.principal);
      return n;
    };
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'One of mine', owner: 'me' }, 'p0');
    const one = await count();
    for (let i = 1; i <= 8; i++) await put(t.ctx, ada.principal, { kind: 'SW', title: `Mine ${i}`, owner: 'me' }, `p${i}`);
    expect(await count()).toBe(one);
  });

  test('many items read at once match each read alone, in the order asked, with their links', async () => {
    const { t, ada } = await seeded();
    for (const [i, title] of ['One', 'Two', 'Three'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title }, `p${i}`);
    await link(t.ctx, ada.principal, 'ADA-2', { rel: 'relates', target: 'ADA-1' }, 'l1');
    await link(t.ctx, ada.principal, 'ADA-2', { rel: 'duplicates', target: 'ADA-3' }, 'l2');
    const ids = (await t.ctx.db.query<{ id: string }>("select id from items order by key desc")).map((r) => r.id);
    const each = await Promise.all(ids.map((id) => stateById(t.ctx.db, id)));
    expect(await statesByIds(t.ctx.db, [...ids, 'no-such-item'])).toEqual(each.map((s) => s!));
    expect((await statesByIds(t.ctx.db, ids)).find((s) => s.key === 'ADA-2')!.links.map((l) => l.rel)).toEqual(['relates', 'duplicates']);
  });

  test('an item relates to or duplicates another item', async () => {
    const { t, ada } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the price list' }, 'p2');
    expect((await link(t.ctx, ada.principal, 'ADA-2', { rel: 'duplicates', target: 'ADA-1' }, 'l1')).line).toBe('ADA-2 duplicates ADA-1');
    expect((await link(t.ctx, ada.principal, 'ADA-1', { rel: 'relates', target: 'ADA-2' }, 'l2')).line).toBe('ADA-1 relates ADA-2');
    const links = await t.json('/api/v1/items/ADA-2', { headers: ada.headers });
    expect((links.body['card'] as { counts: { links: number } }).counts.links).toBe(1);
  });
});

describe('the Work tab narrows and acts on many', () => {
  test('filters by owner, holder, scope, and label, as the find verb does', async () => {
    const { t, ada, ws } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Ada owns', owner: 'me', labels: { size: 'small' } }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Bob owns', owner: 'bob@example.com', labels: { size: 'large' } }, 'p2');
    await hold(t.ctx, ada.principal, 'ADA-2', 'me', 'h2');
    const tab = async (q: string) => workPage(t, `/w/${ws.slug}?tab=work&kind=SW&view=list${q}`, ada.headers);
    const titles = async (q: string) => ((await tab(q)).list?.source.rows ?? []).map((r) => r.title);
    expect(await titles('&owner=bob%40example.com')).toEqual(['Bob owns']);
    expect(await titles('&holder=me')).toEqual(['Bob owns']);
    expect(await titles('&label=size%3Asmall')).toEqual(['Ada owns']);
    expect(await titles('&scope=nowhere')).toContain('Bob owns');
    // A reader who writes the workspace gets the select boxes and the bar of acts.
    const byLabel = await tab('&label=size%3Asmall');
    expect(byLabel.list?.source.pick).toBe(true);
    expect(byLabel.bulk?.states.length).toBeGreaterThan(0);
  });

  test('each act on many lands as its own event through the same gate, and a refusal stays the one card', async () => {
    const { t, ada, bob } = await seeded();
    for (const [i, title] of ['One', 'Two', 'Three'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title }, `p${i}`);
    await hold(t.ctx, ada.principal, 'ADA-3', 'me', 'h3');
    await move(t.ctx, ada.principal, 'ADA-3', { to: 'doing' }, 'm3');
    // What the bar sends: one put or one move per card, each with its own key.
    const sent = async (method: string, path: string, body: unknown, key: string) => t.app.request(path, { method, headers: { ...ada.headers, 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body) });
    for (const k of ['ADA-1', 'ADA-2', 'ADA-3']) expect((await sent('PUT', '/api/v1/items', { item: k, owner: 'bob@example.com' }, `a-${k}`)).ok).toBe(true);
    for (const k of ['ADA-1', 'ADA-2']) expect((await sent('POST', `/api/v1/items/${k}/move`, { to: 'doing' }, `m-${k}`)).ok).toBe(true);
    // Starting took each one; let go, they go back to Open (VAN-3136).
    for (const k of ['ADA-1', 'ADA-2']) expect((await sent('POST', `/api/v1/items/${k}/release`, {}, `x-${k}`)).ok).toBe(true);
    // Finish is the holder's move: it lands on the one card ada holds and is refused on the others, each alone.
    const finished = [];
    for (const k of ['ADA-1', 'ADA-2', 'ADA-3']) finished.push((await sent('POST', `/api/v1/items/${k}/move`, { to: 'done' }, `f-${k}`)).status);
    expect(finished).toEqual([409, 409, 200]);
    const types = await t.ctx.db.query<{ key: string; n: number }>("select i.key, count(*)::int as n from item_events e join items i on i.id = e.item_id where e.type in ('assigned', 'moved') group by i.key order by i.key");
    expect(types).toEqual([{ key: 'ADA-1', n: 3 }, { key: 'ADA-2', n: 3 }, { key: 'ADA-3', n: 3 }]);
    expect((await find(t.ctx, bob.principal, { owner: 'me' })).total).toBe(3);
  });
});
