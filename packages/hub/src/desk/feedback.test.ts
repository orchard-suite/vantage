/** What is wrong with shipped work (VAN-3135 point 7): one row for each problem, each one work an agent takes. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { findItem } from '../tracking/access.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** Ada's shipped item ADA-1, handed to the agents, and a stranger. */
const shipped = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Show the sale price', owner: 'me', delegate: true }, 'p1');
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'done', note: 'It shows on the shop.' }, 'm2');
  return { ada: { headers: ada.headers, principal: ada.principal }, ws: { slug: ws.slug }, stranger: (await t.bearer('stranger')).headers };
});

async function seeded() {
  const t = await shipped();
  const { ada, ws } = t.made;
  const send = (rows: readonly { problem: string; comment: string; files?: readonly File[] }[], key = 'k1') => {
    const form = new FormData();
    form.set('rows', JSON.stringify(rows.map(({ problem, comment }) => ({ problem, comment }))));
    rows.forEach((r, i) => (r.files ?? []).forEach((f) => form.append(`file-${i}`, f)));
    return t.app.request('/api/v1/desk/feedback/ADA-1', { method: 'POST', headers: { authorization: ada.headers.authorization!, 'idempotency-key': key }, body: form });
  };
  return { t, ada, ws, send, stranger: t.made.stranger };
}

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });

describe('feedback on shipped work', () => {
  test('one problem reopens the item, with its words as the note and its files on the item; the plan said so first', async () => {
    const s = await seeded();
    const plan = await s.t.json('/api/v1/desk/feedback/ADA-1', { headers: s.ada.headers });
    expect(plan.body).toMatchObject({ key: 'ADA-1', reopen: { to: 'doing' } });

    const r = await s.send([{ problem: 'broken', comment: 'The old price still shows.', files: [png('shop.png')] }]);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ way: 'reopen', items: [{ key: 'ADA-1', href: `/w/${s.ws.slug}/work/ADA-1` }] });
    const f = await findItem(s.t.ctx, s.ada.principal, 'ADA-1');
    expect(f.item.state).toBe('doing');
    const notes = await s.t.ctx.db.query<{ data: { text?: string; note?: string } }>("select data from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [f.item.id]);
    expect(JSON.stringify(notes[0]!.data)).toContain('It does not work. The old price still shows.');
    const files = await s.t.ctx.db.query<{ name: string }>('select name from item_files where item_id = $1', [f.item.id]);
    expect(files.map((x) => x.name)).toEqual(['shop.png']);
    // Sent again with the same key, it lands once.
    const again = await s.send([{ problem: 'broken', comment: 'The old price still shows.', files: [png('shop.png')] }]);
    expect(await again.json()).toMatchObject({ way: 'reopen', items: [{ key: 'ADA-1' }] });
    expect((await s.t.ctx.db.query('select 1 from item_files where item_id = $1', [f.item.id])).length).toBe(1);
  });

  test('several problems each become a new item that came from it, handed to the agents, with their own files; the shipped item stays done', async () => {
    const s = await seeded();
    const r = await s.send([
      { problem: 'looks', comment: 'The badge is too big.\nIt covers the photo.', files: [png('badge.png'), png('photo.png')] },
      { problem: 'asked', comment: '' },
    ]);
    expect(r.status).toBe(200);
    const sent = (await r.json()) as { way: string; items: { key: string }[] };
    expect(sent).toMatchObject({ way: 'parts', items: [{ key: 'ADA-2' }, { key: 'ADA-3' }] });
    expect((await findItem(s.t.ctx, s.ada.principal, 'ADA-1')).item.state).toBe('done');
    const two = await findItem(s.t.ctx, s.ada.principal, 'ADA-2');
    expect(two.item.title).toBe('It looks wrong: The badge is too big.');
    expect(two.item.delegate).not.toBeNull();
    expect((await findItem(s.t.ctx, s.ada.principal, 'ADA-3')).item.title).toBe('It is not what I asked for');
    const files = await s.t.ctx.db.query<{ name: string }>('select name from item_files where item_id = $1 order by name', [two.item.id]);
    expect(files.map((x) => x.name)).toEqual(['badge.png', 'photo.png']);
    const one = await findItem(s.t.ctx, s.ada.principal, 'ADA-1');
    expect(two.item.links.filter((l) => l.rel === 'came-from').map((l) => l.target)).toEqual([one.item.id]);
  });

  test('only the owner sends it, only once the item shipped, and never with nothing to say', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p2');
    expect((await s.t.json('/api/v1/desk/feedback/ADA-2', { headers: s.ada.headers })).status).toBe(400);
    expect((await s.send([])).status).toBe(400);
    expect((await s.send([{ problem: 'sad', comment: 'x' }])).status).toBe(400);
    expect((await s.t.json('/api/v1/desk/feedback/ADA-1', { headers: s.stranger })).status).toBeOneOf([403, 404]);
  });
});
