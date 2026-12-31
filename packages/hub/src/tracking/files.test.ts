import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { agent } from '../mcp/testing.ts';
import { bare, world } from '../testing.ts';
import { capped, TooLarge } from '../blob/blob.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
views: []
`;

describe('files on items', () => {
  test('a file past the old 25 MB cap initiatives in and comes back whole, and its bytes live in the store, not the database', async () => {
    const t = await bare();
    const me = await t.bearer('author');
    const hub = await agent(t, me.headers);
    await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] });
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: A recording\n---\n' }] });
    const bytes = new Uint8Array(40 * 1024 * 1024).map((_, i) => (i * 31) & 255);
    const sent = await t.app.request('/api/v1/items/AUTH-1/files?name=walkthrough.mp4', { method: 'POST', headers: { ...me.headers, 'content-type': 'video/mp4', 'idempotency-key': 'big-file' }, body: new Blob([bytes]).stream(), duplex: 'half' } as RequestInit);
    expect(sent.status).toBe(200);
    const [row] = await t.ctx.db.query<{ id: string; size: number; blob_key: string }>('select id, size, blob_key from item_files');
    expect(row!.size).toBe(bytes.length);
    const back = await t.app.request(`/api/v1/items/AUTH-1/files/${row!.id}`, { headers: me.headers });
    expect(back.headers.get('content-length')).toBe(String(bytes.length));
    const hash = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    expect(hash(new Uint8Array(await back.arrayBuffer()))).toBe(hash(bytes));
    // The database holds the key and the size; no row of it is near the file's size.
    const [largest] = await t.ctx.db.query<{ n: number }>("select max(octet_length(data::text))::int as n from item_events where type = 'attached'");
    expect(largest!.n).toBeLessThan(1000);
  });

  test('a capped initiative errors past its limit, so a store keeps nothing', async () => {
    const over = capped(new Blob([new Uint8Array(11)]).stream(), 10);
    await expect(new Response(over).arrayBuffer()).rejects.toBeInstanceOf(TooLarge);
    expect((await new Response(capped(new Blob([new Uint8Array(10)]).stream(), 10)).arrayBuffer()).byteLength).toBe(10);
  });

  test('removing a file deletes its bytes, opens the line it proved, and keeps only who, which name, and why; a writer who neither attached nor owns it is refused', async () => {
    const t = await shared();
    const { ada, bo, cy } = t.made;
    const cyHub = await agent(t, cy.headers);
    const png = Buffer.from('\x89PNG\r\n\x1a\n private pixels').toString('base64');
    await cyHub.call('vantage_item', { actions: [{ item: 'SW-1', attach: { name: 'board.png', data: png, contentType: 'image/png' } }, { item: 'SW-1', tick: { criterion: 1, picture: 'board.png' } }] });
    const [row] = await t.ctx.db.query<{ id: string; blob_key: string }>('select id, blob_key from item_files');
    const remove = (headers: Record<string, string>, note: string) => t.json(`/api/v1/items/SW-1/files/${row!.id}`, { method: 'DELETE', headers: { ...headers, 'idempotency-key': note }, body: JSON.stringify({ note }) });
    const refused = await remove(bo.headers, 'not mine');
    expect(refused.status).toBe(403);
    expect(String(refused.body['error'])).toContain('only the person who attached a file');
    expect(await t.ctx.blob.size(row!.blob_key)).toBeGreaterThan(0);
    // The person who attached it removes it through their agent, by name.
    const line = await cyHub.call('vantage_item', { actions: [{ item: 'SW-1', detach: { file: 'board.png', note: 'shows a real address' } }] });
    expect(line).toContain('; its bytes are deleted, and a Done when line it proved is open again');
    expect(await t.ctx.blob.size(row!.blob_key)).toBeUndefined();
    expect((await t.ctx.db.query('select 1 from item_files')).length).toBe(0);
    expect((await t.app.request(`/api/v1/items/SW-1/files/${row!.id}`, { headers: ada.headers })).status).toBe(404);
    expect(await cyHub.call('vantage_read', { addresses: ['SW-1#criteria'] })).not.toContain('board.png');
    const [gone] = await t.ctx.db.query<{ data: Record<string, unknown>; actor_id: string }>("select data, actor_id from item_events where type = 'detached'");
    expect(gone!.data).toEqual({ type: 'detached', fileId: row!.id, name: 'board.png', note: 'shows a real address' });
    expect(gone!.actor_id).toBe(cy.principal.userId);
  });

  test('a picture alone answers a question, and the agent that asked reads the picture itself; an answer refused leaves no file', async () => {
    const t = await shared();
    const { ada, cy } = t.made;
    const hub = await agent(t, ada.headers);
    const ask = (question: string) => hub.call('vantage_item', { actions: [{ item: 'SW-1', ask: question, header: 'The board', why: 'The board waits on it.', words: true, asks: 'yours' }] });
    await ask('What does the board show now?');
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
    const bytes = Buffer.from('\x89PNG\r\n\x1a\n the board', 'latin1');
    const form = new FormData();
    form.set('file', new File([bytes], 'board.png', { type: 'image/png' }));
    const kept = (await (await t.app.request('/api/v1/me/comments/pictures', { method: 'POST', headers: browser, body: form })).json()) as { id: string };
    const answer = (headers: Record<string, string>, body: unknown) => t.json('/api/v1/items/SW-1/answer', { method: 'POST', headers: { ...headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    const files = () => t.ctx.db.query<{ id: string; name: string }>('select id, name from item_files');
    // A picture that is not in the reader's own store, and one named by somebody else, land nothing.
    expect((await answer(cy.headers, { pictures: [kept] })).status).toBe(409);
    expect(await files()).toEqual([]);
    expect((await answer(browser, { pictures: [kept] })).status).toBe(200);
    const [file] = await files();
    expect(file!.name).toBe('board.png');
    expect(await hub.call('vantage_read', { addresses: ['SW-1#history'] })).toContain(`#files/${file!.id}`);
    const seen = (await hub.client.callTool({ name: 'vantage_read', arguments: { addresses: [`SW-1#files/${file!.id}`] } })).content as { type: string; data?: string; mimeType?: string }[];
    expect(seen.filter((c) => c.type === 'image')).toEqual([{ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' }]);
    // With its question answered, the same picture sent again lands nothing.
    expect((await answer(browser, { pictures: [kept] })).status).toBeGreaterThanOrEqual(400);
    expect((await files()).length).toBe(1);
  });

  test('a mockup stays on its item: its body and a note draw it by name, a note says where it came from, and an agent reads its caption and opens it', async () => {
    const t = await shared();
    const { ada } = t.made;
    const hub = await agent(t, ada.headers);
    const act = (a: Record<string, unknown>) => hub.call('vantage_item', { actions: [{ item: 'SW-1', ...a }] });
    const b64 = (text: string) => Buffer.from(text).toString('base64');
    const page = '<h1>Price board</h1><p>One price, large.</p>';
    await act({ attach: { name: 'board v2.html', data: b64(page), contentType: 'text/html', caption: '  The board we agreed on  ' } });
    await act({ attach: { name: 'live.png', data: b64('one'), contentType: 'image/png' } });
    await act({ attach: { name: 'live.png', data: b64('two'), contentType: 'image/png', shot: { screen: 'Price board', when: 'after', data: 'Demo shop' } } });
    const [mock, old, live] = (await t.ctx.db.query<{ id: string }>('select id from item_files order by created_at')).map((r) => r.id);
    await hub.call('vantage_patch', { edits: [{ address: 'SW-1', old: '## Done when', new: '![The plan](board v2.html)\n\n## Done when' }] });
    await act({ note: 'It shipped: ![the board now](live.png), not ![x](gone.png).', from: 'https://hub.test/w/shop/talk' });

    const model = (await t.json('/w/shop/work/SW-1', { headers: { ...ada.headers, 'x-vantage-page': '1' } })).body as unknown as { view: { item: { files: { name: string; caption?: string; day: string }[]; body: { lead: { html: string } }; notes: { rows: { head: string; said: { html: string; files?: unknown }[] }[] } } } };
    const { files, body, notes } = model.view.item;
    expect(files.map((f) => [f.name, f.caption])).toEqual([['board v2.html', 'The board we agreed on'], ['live.png', undefined], ['live.png', 'Price board, after the change, on Demo shop']]);
    expect(files[0]!.day).toBeTruthy();
    expect(body.lead.html).toContain(`src="/api/v1/items/SW-1/files/${mock}/view" sandbox=""`);
    const [note] = notes.rows.find((r) => r.head === 'It shipped: the board now, not x.')!.said;
    // The newest file of the name is the one meant, it is not named a second time, and a name that is no file stays words.
    expect(note!.html).toContain(`src="/api/v1/items/SW-1/files/${live}/view"`);
    expect(note!.html).not.toContain(old!);
    expect(note!.html).toContain('<span class="v-fig-missing">x</span>');
    expect(note!.html).toContain('https://hub.test/w/shop/talk');
    expect(note!.files).toBeUndefined();

    const read = await hub.call('vantage_read', { addresses: ['SW-1'] });
    expect(read).toMatch(new RegExp(`board v2\\.html: The board we agreed on \\(attached \\d{4}-\\d\\d-\\d\\d; vantage_read SW-1#files/${mock}\\)`));
    // The words it reads go back with an edit, so a write that carries them is no change to the files.
    expect((await hub.attempt('vantage_write', { writes: [{ address: 'SW-1', text: read.slice(read.indexOf('---\n'), read.indexOf('cached price.') + 13).replace('The price board', 'The board of prices') }] })).text).not.toContain('is not written');
    expect(await hub.call('vantage_read', { addresses: [`SW-1#files/${mock}`] })).toContain(page);
    expect((await hub.attempt('vantage_item', { actions: [{ item: 'SW-1', attach: { name: 'a.txt', data: b64('a'), caption: 'x'.repeat(300) } }] })).text).toContain('caption');
  });
});

/** A shared space: ada owns it, bo and cy write it, and SW-1, ada's, has a picture line. */
const shared = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bo = await t.bearer('bo', { admin: false });
  const cy = await t.bearer('cy', { admin: false });
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }, { who: 'cy@example.com', role: 'author' }] }) })).status).toBe(200);
  expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  await (await agent(t, ada.headers)).call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: The price board\nowner: ada@example.com\n---\n## Done when\n\n- (picture) The board shows the cached price.\n' }] });
  return { ada, bo, cy };
});
