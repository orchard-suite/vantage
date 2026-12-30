import { describe, expect, test } from 'bun:test';
import { headVersionOf, testUser, world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { kindNamed } from './kinds.ts';
import { changes, find, get } from './read.ts';
import { rebuild } from './store.ts';
import { PAGE_HEADER, SEEN_HEADER } from '../web/app-paths.ts';
import { hold, link, move, note, put } from './write.ts';

const REQUESTS = `title: Requests
kind:
  prefix: REQ
  name: Requests
  labels:
    - { name: area, type: choice, choices: [api, web] }
    - { name: points, type: number }
  roles:
    approver: [boss@example.com]
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How a request moves
    states:
      - { id: asked, text: Asked, class: not-started }
      - { id: approved, text: Approved, class: in-progress }
      - { id: done, text: Done, class: done }
      - { id: declined, text: Declined, class: parked }
    moves:
      - { from: asked, to: approved, label: approve, who: [approver], approval: true }
      - { from: asked, to: declined, label: decline, who: [approver], needs: [note] }
      - { from: approved, to: done, label: finish, who: [holder] }
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const saved = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: REQUESTS }) });
  expect(saved.status).toBe(201);
  const boss = (await testUser(t.ctx, 'boss')).principal;
  const stranger = (await testUser(t.ctx, 'stranger')).principal;
  return { boss, me, stranger, ws };
});

async function seeded() {
  const t = await base();
  const { boss, me, stranger, ws } = t.made;
  return { t, me: me.principal, ws, boss, stranger, headers: me.headers };
}

const refused = async (run: Promise<unknown>): Promise<HttpError> => {
  try {
    await run;
  } catch (err) {
    if (err instanceof HttpError) return err;
    throw err;
  }
  throw new Error('it was not refused');
};

describe('tracked items', () => {
  test('saving a document with a kind block makes the kind, and a code that names it is one no registry may take', async () => {
    const { t, ws, headers } = await seeded();
    const reg = await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers, body: JSON.stringify({ prefix: 'REQ', name: 'Clash' }) });
    expect(reg.status).toBe(409);
  });

  test('put makes an item that starts where its lifecycle starts, and a write sent twice answers once', async () => {
    const { t, me } = await seeded();
    const a = await put(t.ctx, me, { kind: 'REQ', title: 'A new api key', labels: { area: 'api', points: 3 } }, 'k1');
    expect(a.line).toBe('created AUTH-1: A new api key (Asked)');
    const again = await put(t.ctx, me, { kind: 'REQ', title: 'A new api key', labels: { area: 'api', points: 3 } }, 'k1');
    expect(again).toEqual({ status: 'repeat', line: a.line, key: 'AUTH-1' });
    expect((await find(t.ctx, me, { kinds: ['REQ'] })).total).toBe(1);
    expect((await refused(put(t.ctx, me, { kind: 'REQ', title: 'Bad', labels: { area: 'mobile' } }, 'k2'))).message).toContain('one of api, web');
    expect((await refused(put(t.ctx, me, { kind: 'REQ', title: 'Bad', labels: { nested: 'x' } }, 'k3'))).message).toContain('no label nested');
    const changed = await put(t.ctx, me, { item: 'AUTH-1', labels: { points: 5 } }, 'k4');
    expect(changed.line).toBe('saved AUTH-1 (labels)');
    expect((await put(t.ctx, me, { item: 'AUTH-1', labels: { points: 5 } }, 'k5')).status).toBe('unchanged');
  });

  test('the gate refuses every move the lifecycle does not draw, and names the moves that are open', async () => {
    const { t, me, boss } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'More disk' }, 'k1');
    const notDrawn = await refused(move(t.ctx, me, 'AUTH-1', { to: 'done' }, 'm1'));
    expect(notDrawn.status).toBe(409);
    expect(notDrawn.message).toContain('draws no move from asked to done');
    const own = await refused(move(t.ctx, me, 'AUTH-1', { to: 'approved' }, 'm2'));
    expect(own.message).toContain('is for approver');
    const coauthor = (await testUser(t.ctx, 'coauthor')).principal;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g2', $1, $2, 'user', $3, 'author')", [me.orgId, (await findItem(t.ctx, me, 'AUTH-1')).item.workspaceId, coauthor.userId]);
    const notYours = await refused(move(t.ctx, coauthor, 'AUTH-1', { to: 'approved' }, 'm5'));
    expect(notYours.message).toContain('is for approver');
    const needsNote = await refused(move(t.ctx, boss, 'AUTH-1', { to: 'declined' }, 'm3'));
    expect(needsNote.message).toContain('needs a note');
    expect(needsNote.message).toContain('approve → approved');
    expect((await move(t.ctx, boss, 'AUTH-1', { to: 'approved' }, 'm4')).line).toBe('AUTH-1 moved asked → approved (approve)');
  });

  test('a press on a page that is behind is refused only when what it rests on changed, in the words its page shows', async () => {
    const { t, me, ws, headers } = await seeded();
    const send = (as: Record<string, string>, seen: number | undefined, method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...as, ...(seen === undefined ? {} : { [SEEN_HEADER]: String(seen) }) }, body: JSON.stringify(body) });
    const page = async (key: string): Promise<number> => {
      const r = await t.app.request(`/w/${ws.slug}/work/${key}`, { headers: { ...headers, [PAGE_HEADER]: '1' } });
      return Number(r.headers.get(SEEN_HEADER));
    };
    const { headers: bossHeaders, principal: boss } = await t.bearer('boss');
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $2, 'author' from workspaces where slug = $1", [ws.slug, boss.userId]);
    for (const [i, title] of ['More disk', 'More memory', 'More cores'].entries()) await put(t.ctx, me, { kind: 'REQ', title, body: 'Two of them.' }, `k${i}`);
    const seen = await page('AUTH-1');
    expect(seen).toBeGreaterThan(0);

    // The plan was rewritten: the approval is not sent, by its own button or in a batch. A note stops nothing.
    await put(t.ctx, me, { item: 'AUTH-1', body: 'Two hundred of them.' }, 'e1');
    const say = 'The plan changed since you opened this page, so your approval was not sent.';
    const yes = await send(bossHeaders, seen, 'POST', '/items/AUTH-1/move', { to: 'approved' });
    expect([yes.status, yes.body['details']]).toEqual([409, { say, moved: true }]);
    const batch = await send(bossHeaders, seen, 'POST', '/items/batch', { actions: [{ verb: 'move', item: 'AUTH-1', to: 'approved', key: 'b1' }] });
    expect((batch.body['results'] as unknown[])[0]).toMatchObject({ status: 'refused', moved: say });
    expect((await findItem(t.ctx, me, 'AUTH-1')).item.state).toBe('asked');
    await note(t.ctx, me, 'AUTH-2', 'Soon, please.', 'n1');
    expect((await send(bossHeaders, seen, 'POST', '/items/AUTH-2/move', { to: 'approved' })).status).toBe(200);
    // Read again, or told by a caller with no page, the same press goes through.
    expect((await send(bossHeaders, undefined, 'POST', '/items/AUTH-1/move', { to: 'approved' })).status).toBe(200);
    const moved = await send(headers, seen, 'POST', '/items/AUTH-1/move', { to: 'declined', note: 'No.' });
    expect((moved.body['details'] as { say: string }).say).toBe('This item moved to Approved since you opened this page, so it was not moved.');

    // An edit is refused for the field someone else wrote, and saved for any other; a person's own edits stop nothing.
    await put(t.ctx, me, { item: 'AUTH-3', title: 'Many more cores', labels: { points: 3 } }, 'e2');
    const title = await send(bossHeaders, seen, 'PUT', '/items', { item: 'AUTH-3', title: 'Fewer cores' });
    expect([title.status, (title.body['details'] as { say?: string } | undefined)?.say]).toEqual([409, 'The title changed since you opened this page, so yours was not saved.']);
    const points = await send(bossHeaders, seen, 'PUT', '/items', { item: 'AUTH-3', labels: { points: 1 } });
    expect((points.body['details'] as { say?: string } | undefined)?.say).toBe('The points changed since you opened this page, so yours was not saved.');
    expect((await send(bossHeaders, seen, 'PUT', '/items', { item: 'AUTH-3', labels: { area: 'api' } })).status).toBe(201);
    expect((await send(headers, seen, 'PUT', '/items', { item: 'AUTH-3', title: 'A few more cores' })).status).toBe(201);
    expect((await findItem(t.ctx, me, 'AUTH-3')).item).toMatchObject({ title: 'A few more cores', labels: { points: 3, area: 'api' } });
  });

  test('the person who asked approves their own request when a role names them, unless the space turns self approval off (VAN-2031)', async () => {
    const { t, boss, ws, headers } = await seeded();
    // The boss writes the workspace too, so the boss may ask.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $2, 'author' from workspaces where slug = $1", [ws.slug, boss.userId]);
    expect(headers).toBeDefined();
    await put(t.ctx, boss, { kind: 'REQ', title: 'My own raise' }, 'k1');
    await put(t.ctx, boss, { kind: 'REQ', title: 'My own desk' }, 'k2');
    expect((await move(t.ctx, boss, 'AUTH-1', { to: 'approved' }, 'm1')).line).toContain('approved');
    await t.ctx.db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{approvals}', '{"self_approve": false}'::jsonb) where slug = $1`, [ws.slug]);
    const own = await refused(move(t.ctx, boss, 'AUTH-2', { to: 'approved' }, 'm2'));
    expect(own.message).toContain('the space turns self approval off');
  });

  test('a person named on an item sees that item and nothing else; a person named nowhere sees nothing', async () => {
    const { t, me, boss, stranger } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'Waits for the boss' }, 'k1');
    await put(t.ctx, me, { kind: 'REQ', title: 'Also waits' }, 'k2');
    await move(t.ctx, boss, 'AUTH-2', { to: 'approved' }, 'm1');
    // AUTH-1 waits on a move the boss's role makes, so it names the boss; AUTH-2 has moved past it.
    expect((await find(t.ctx, boss, { kinds: ['REQ'] })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    expect((await findItem(t.ctx, boss, 'AUTH-1')).caller.role).toBeUndefined();
    expect((await refused(findItem(t.ctx, boss, 'AUTH-2'))).status).toBe(404);
    expect((await find(t.ctx, stranger, { kinds: ['REQ'] })).total).toBe(0);
    expect((await refused(findItem(t.ctx, stranger, 'AUTH-1'))).status).toBe(404);
    expect((await changes(t.ctx, stranger, {})).changes).toHaveLength(0);
    // Being named grants moves and no other write.
    expect((await refused(note(t.ctx, boss, 'AUTH-1', 'a word', 'n1'))).status).toBe(403);
  });

  test('the state table folds from the events, and the feed only moves forward', async () => {
    const { t, me, boss } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'Parent work', labels: { area: 'web' } }, 'k1');
    await move(t.ctx, boss, 'AUTH-1', { to: 'approved' }, 'm1');
    await hold(t.ctx, me, 'AUTH-1', 'me', 'h1');
    await note(t.ctx, me, 'AUTH-1', 'Started on the web side.', 'n1');
    await put(t.ctx, me, { item: 'AUTH-1', title: 'Parent work, renamed', labels: { points: 8 } }, 'k2');
    await move(t.ctx, me, 'AUTH-1', { to: 'done' }, 'm2');
    const id = (await findItem(t.ctx, me, 'AUTH-1')).item.id;
    const { folded, stored } = await rebuild(t.ctx.db, id);
    expect(folded).toEqual(stored!);
    expect(stored!.state).toBe('done');
    expect(stored!.notes).toBe(1);
    const feed = await changes(t.ctx, me, { limit: 3 });
    expect(feed.changes.map((c) => c.type)).toEqual(['created', 'moved', 'held']);
    const rest = await changes(t.ctx, me, { after: feed.next });
    expect(rest.changes.map((c) => c.type)).toEqual(['noted', 'changed', 'moved']);
    const positions = [...feed.changes, ...rest.changes].map((c) => c.position);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  test('a card has a fixed size, names the moves open to the reader, and answers an item it holds as unchanged', async () => {
    const { t, me, boss } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'Card' }, 'k1');
    for (let i = 0; i < 30; i++) await note(t.ctx, me, 'AUTH-1', `note ${i} `.repeat(40), `n${i}`);
    const [first] = await get(t.ctx, boss, ['AUTH-1']);
    if (!first || !('card' in first)) throw new Error('no card');
    expect(first.card.moves).toEqual(['approve → approved', 'decline → declined (needs note)']);
    expect(first.card.counts.notes).toBe(30);
    expect(JSON.stringify(first.card).length).toBeLessThan(1200);
    const [again] = await get(t.ctx, boss, ['AUTH-1'], { 'AUTH-1': first.card.version });
    expect(again).toEqual({ key: 'AUTH-1', unchanged: first.card.version });
    const counts = await find(t.ctx, me, { countBy: 'state' });
    expect(counts.counts).toEqual({ asked: 1 });
  });

  test('a kind with items keeps every state an item is in, and a new code in its file moves no key', async () => {
    const { t, me, ws, headers } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'Pinned' }, 'k1');
    const doc = ((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { headers })).body['documents'] as { slug: string }[])[0]!;
    const renamed = await t.json(`/api/v1/workspaces/${ws.slug}/documents/${doc.slug}`, { method: 'PUT', headers, body: JSON.stringify({ yaml: REQUESTS.replace('prefix: REQ', 'prefix: ASK'), expectedVersion: await headVersionOf(t, ws.slug, doc.slug) }) });
    expect(renamed.status).toBe(200);
    // The item keeps its key, and both codes name the kind.
    expect((await findItem(t.ctx, me, 'AUTH-1')).item.title).toBe('Pinned');
    expect((await kindNamed(t.ctx.db, me.orgId, 'ASK'))?.id).toBe((await kindNamed(t.ctx.db, me.orgId, 'REQ'))?.id);
    const withoutAsked = REQUESTS.replace('      - { id: asked, text: Asked, class: not-started }\n', '')
      .replace('      - { from: asked, to: approved, label: approve, who: [approver], approval: true }\n', '')
      .replace('from: asked, to: declined', 'from: approved, to: declined');
    const dropped = await t.json(`/api/v1/workspaces/${ws.slug}/documents/${doc.slug}`, { method: 'PUT', headers, body: JSON.stringify({ yaml: withoutAsked, expectedVersion: await headVersionOf(t, ws.slug, doc.slug) }) });
    expect(dropped.status).toBe(400);
    expect(JSON.stringify(dropped.body)).toContain('are in state asked');
  });

  test('links name items, and an item is part of another only when its kind lists the part', async () => {
    const { t, me } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'One' }, 'k1');
    await put(t.ctx, me, { kind: 'REQ', title: 'Two' }, 'k2');
    expect((await link(t.ctx, me, 'AUTH-2', { rel: 'came-from', target: 'AUTH-1' }, 'l1')).line).toBe('AUTH-2 came-from AUTH-1');
    expect((await refused(link(t.ctx, me, 'AUTH-2', { rel: 'part-of', target: 'AUTH-1' }, 'l2'))).message).toContain('lists no kinds as its parts');
    expect((await link(t.ctx, me, 'AUTH-2', { rel: 'waits-on', target: 'AUTH-1' }, 'l3')).line).toBe('AUTH-2 waits-on AUTH-1');
    expect((await refused(link(t.ctx, me, 'AUTH-2', { rel: 'waits-on', target: 'AUTH-2' }, 'l4'))).message).toContain('cannot link to itself');
  });

  test('a kind that draws its own lifecycle sends each state\'s live count, counting only what the reader may see', async () => {
    const { t, me, headers, stranger } = await seeded();
    await put(t.ctx, me, { kind: 'REQ', title: 'One' }, 'k1');
    await put(t.ctx, me, { kind: 'REQ', title: 'Two' }, 'k2');
    const doc = (await t.ctx.db.query<{ id: string }>("select document_id as id from item_kinds where id = (select kind_id from key_codes where code = 'REQ')"))[0]!.id;
    const plan = (await t.json(`/api/v1/documents/${doc}/plan`, { headers })).body as { lifecycle: { view: string; kind: string; name: string; counts: Record<string, number> } };
    expect(plan.lifecycle).toEqual({ view: 'flow', kind: 'author/requests', name: 'Requests', counts: { asked: 2 } });
    expect(stranger).toBeDefined();
  });
});

export type { Principal };