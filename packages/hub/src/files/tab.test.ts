/** The files tab, what Sprout changed and its Undo, and the name list (VAN-5028 points 11 and 12): the hub answers from its own rows, and the worker reaches the store as the person. */
import { describe, expect, test } from 'bun:test';
import { patch, write } from '../text/change.ts';
import { wordText } from '../../../office/src/docx.ts';
import { excelText } from '../../../office/src/xlsx.ts';
import { recentThings } from '../web/recent.ts';
import { fileActs } from './acts.ts';
import { changesOf } from './changes.ts';
import { RUN_HEADER } from '@vantage/mcp';
import { driveWorld, etag, SITE } from './fixture.ts';
import { filesHome } from './home.ts';
import { linkId } from './address.ts';
import { refreshLists } from './refresh.ts';
import { noteSaved } from './saved.ts';
import { withStore } from './session.ts';

const mcp = { surface: 'mcp' } as const;

/** The drive with a conversation of Bob's that Sprout works in. */
async function working(env: Parameters<typeof driveWorld> = []) {
  const w = await driveWorld(...env);
  const { db } = w.t.ctx;
  const p = w.bob.principal;
  await db.query("insert into sprout_conversation_rows (id, org_id, user_id, title, host) values ('cnv-1', $1, $2, 'Counter plans', 'sandbox')", [p.orgId, p.userId]);
  const sprout = { ...p, conversation: 'cnv-1' };
  const word = (from: string, to: string) => patch(w.t.ctx, sprout, [{ address: 'files/DOC1', old: from, new: to }], mcp);
  const home = (as = p) => filesHome(w.t.ctx, as);
  const undo = async () => {
    const [c] = await changesOf(db, p.userId, { newest: 1 });
    return w.t.json(`/api/v1/files/changes/${c!.id}/undo`, { method: 'POST', headers: w.bob.headers, body: '{}' });
  };
  /** Reads everyone's list now, as the worker does once it is due. */
  const read = async () => {
    await db.query("update drive_marks set read_at = 'epoch', looked_at = now()");
    await refreshLists(w.t.ctx);
  };
  /** The person looks at the tab, which puts them on the worker's round. */
  const look = () => w.t.app.request('/library?tab=files', { headers: w.bob.headers });
  return { ...w, db, p, sprout, word, home, undo, read, look };
}

describe('what a person sees of files', () => {
  test("is their own alone: not a coworker's, not an admin's who views as them", async () => {
    const { t, ada, cy, p, bob, word, look, read, home, db } = await working();
    await word('every counter', 'each counter');
    await t.json('/api/v1/files/DOC1/view', { headers: bob.headers });
    await look();
    await read();
    expect((await home()).changed.map((c) => [c.file.name, c.what, c.chat?.title])).toEqual([['Rollout.docx', '1 line changed', 'Counter plans']]);
    const viewing = { ...p, viewAs: { by: ada.principal.userId } } as typeof p;
    for (const as of [cy.principal, ada.principal, viewing]) {
      const h = await home(as);
      expect([h.changed, h.opened, h.named, h.all.files]).toEqual([[], [], [], []]);
    }
    const [c] = await changesOf(db, p.userId, { newest: 1 });
    expect((await t.json(`/api/v1/files/changes/${c!.id}/undo`, { method: 'POST', headers: ada.headers, body: '{}' })).status).toBe(404);
    expect((await t.json('/api/v1/files/cards?file=DOC1', { headers: cy.headers })).body['cards']).toEqual([{ address: 'files/DOC1', changes: [] }]);
    expect((await recentThings(t.ctx, p.userId, [], true)).map((r) => r.label)).toEqual(['Rollout.docx']);
    expect(await recentThings(t.ctx, p.userId, [], false)).toEqual([]);
  });

  test('never names a file their work links to that they may not open', async () => {
    const { t, p, db, site, rt, look, read, home } = await working();
    site.set('S1', { name: 'Layoffs.docx', tag: 1, bytes: new Uint8Array([1]), was: [] });
    const link = 'https://shop.example.com/sites/Counters/Shared%20Documents/Layoffs.docx';
    const page = 'title: Stock notes\nviews:\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n';
    const [made] = await write(t.ctx, p, [{ address: 'shop-floor/stock-notes', text: page }, { address: 'shop-floor/stock-notes/pages/notes.md', text: `# Stock notes\n\nCounted from ${link}.\n` }], undefined, mcp);
    expect(made).toMatchObject({ status: 'created' });
    await db.query("update documents set updated_at = updated_at - interval '1 minute'");
    rt.deny.add('S1');
    await look();
    await read();
    expect((await home()).named).toEqual([]);
    expect(await (await look()).text()).not.toContain('Layoffs');
    expect(await db.query('select 1 from person_files')).toEqual([]);
    rt.deny.clear();
    await db.query("update file_links set read_at = now() - interval '2 days'");
    await read();
    expect((await home()).named.map((n) => [n.file.address, n.file.place, n.in.title])).toEqual([[`files/${SITE}~S1`, 'Counters', 'Stock notes']]);
  });

  test('never waits for the store: the tab, a file, known names, chat cards, and Undo answer while it is silent', async () => {
    const { t, bob, rt, word, look, read, undo } = await working();
    await word('every counter', 'each counter');
    await look();
    await read();
    rt.silent = true;
    rt.calls.length = 0;
    for (const path of ['/library?tab=files', '/files/DOC1', '/files/NEVER1', '/search?q=Rollout', '/api/v1/files/known?q=roll', '/api/v1/files/all', '/api/v1/files/cards?file=DOC1']) {
      const res = await t.app.request(path, { headers: bob.headers });
      expect([path, res.status]).toEqual([path, 200]);
      if (!path.includes('NEVER1')) expect(await res.text()).toContain('Rollout.docx');
    }
    const pressed = await undo();
    expect([pressed.status, (pressed.body['change'] as { undo: unknown }).undo]).toEqual([202, { state: 'asked' }]);
    expect(rt.calls).toEqual([]);
  });
});

describe('Undo', () => {
  test('puts back what was there before a change of many cells, after the page is gone, and only once', async () => {
    const { t, sprout, drive, home, undo } = await working();
    const f = drive.get('XL!2')!;
    const was = excelText(f.bytes).text;
    await write(t.ctx, sprout, [{ address: 'files/XL!2', text: was.replace('B2: 120.5', 'B2: 1').replace('B3: 80', 'B3: 2') }], undefined, mcp);
    expect(f.tag).toBe(3);
    await fileActs(t.ctx);
    expect((await home()).changed[0]).toMatchObject({ what: '2 cells set', undo: { state: 'ready' } });
    await undo();
    await fileActs(t.ctx);
    expect(excelText(f.bytes).text).toBe(was);
    expect((await home()).changed[0]!.undo).toMatchObject({ state: 'done' });
    await undo();
    await fileActs(t.ctx);
    expect(f.tag).toBe(4);
  });

  test('is refused once someone changed the file since, and their change stays', async () => {
    const { t, drive, word, home, undo } = await working();
    await word('every counter', 'each counter');
    await fileActs(t.ctx);
    const f = drive.get('DOC1')!;
    f.was.push(f.bytes);
    f.tag += 1;
    await undo();
    await fileActs(t.ctx);
    expect(wordText(f.bytes).text).toContain('each counter');
    expect((await home()).changed[0]!.undo).toEqual({ state: 'refused', why: 'someone changed it since' });
  });

  test('one a worker left midway is found done, never done again over a newer change', async () => {
    const { t, db, drive, word, home, undo } = await working();
    await word('every counter', 'each counter');
    await fileActs(t.ctx);
    await undo();
    const f = drive.get('DOC1')!;
    // The worker put the version before back, and stopped before it said so.
    await db.query("update file_changes set undo_from = '2.0', taken_until = now() - interval '1 second'");
    f.was.push(f.bytes);
    f.bytes = f.was[0]!;
    f.tag += 1;
    await fileActs(t.ctx);
    expect([f.tag, (await home()).changed[0]!.undo?.state]).toEqual([3, 'done']);
  });
});

test("a change Sprout makes from the shared host is its conversation's, and never another person's", async () => {
  const { t, ada, bob, home } = await working();
  const patchAs = (who: typeof bob, old: string, now: string) => t.app.request('/mcp', { method: 'POST', headers: { ...who.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', [RUN_HEADER]: 'conversation:cnv-1' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vantage_patch', arguments: { edits: [{ address: 'files/DOC1', old, new: now }] } } }) });
  expect((await patchAs(bob, 'every counter', 'each counter')).status).toBe(200);
  expect((await home()).changed.map((c) => [c.file.name, c.what, c.chat?.title])).toEqual([['Rollout.docx', '1 line changed', 'Counter plans']]);
  const took = () => t.ctx.db.query('select 1 from sprout_made').then((r) => r.length);
  expect(await took()).toBe(1);
  await patchAs(ada, 'each counter', 'one counter');
  expect(await took()).toBe(1);
});

describe('a file another tool saved', () => {
  test('stands once in the list with its Undo, however often its answer is told', async () => {
    const { t, db, p, bob, drive, rt, home, undo, look, read } = await working();
    const f = drive.get('DOC1')!;
    f.was.push(f.bytes);
    f.bytes = new Uint8Array([9]);
    f.tag += 1;
    const ctx = { ...t.ctx, config: { ...t.ctx.config, SPROUT_FILE_SAVERS: ['shelf.upload_file'] } };
    const end = { call: 'c1', error: false, output: '{"item":{"name":"Rollout.docx","webUrl":"https://files.example.com/DOC1"}}' };
    const told = (name: string) => noteSaved(ctx, db, { id: 'cnv-1', org_id: p.orgId, user_id: p.userId }, end, () => name);
    expect(await told('mcp__shelf__list_files')).toEqual([]);
    expect(await told('mcp__shelf__upload_file')).toMatchObject([{ verb: 'saved', address: `files/${linkId('https://files.example.com/DOC1')}`, title: 'Rollout.docx' }]);
    expect(await told('mcp__shelf__upload_file')).toEqual([]);
    // A store that opens no link yet: the save stays listed, and the feed's own row says which file it is.
    f.modified = new Date().toISOString();
    rt.deny.add('DOC1');
    await fileActs(t.ctx);
    expect((await home()).changed.map((c) => [c.file.name, c.what, c.undo?.state])).toEqual([['Rollout.docx', 'Saved', undefined]]);
    await look();
    await read();
    rt.deny.clear();
    rt.calls.length = 0;
    await db.query('update file_changes set taken_until = null');
    await fileActs(t.ctx);
    expect(rt.calls.filter((c) => c.inputs.path.includes('/shares/'))).toEqual([]);
    await read();
    expect((await home()).changed.map((c) => [c.file.address, c.what, c.undo?.state])).toEqual([['files/DOC1', 'Saved as a new version', 'ready']]);
    // The journal is told which files each turn changed, and no other turn of the chat is given them.
    const hour = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
    for (const [from, to] of [[-3, -2], [-1, 0], [1, 2]] as const) expect((await t.json('/api/v1/journal/turns', { method: 'POST', headers: bob.headers, body: JSON.stringify({ source: 'sprout', conversation: 'cnv-1', startedAt: hour(from), endedAt: hour(to), prompt: 'Fix the plan', messages: ['Done.'] }) })).body['kept']).toBe(true);
    const turns = (await t.json('/api/v1/journal/turns', { headers: bob.headers })).body['turns'] as { words: string }[];
    expect(turns.map((x) => /\[Rollout\.docx\]\(\S+\/files\/DOC1\): Saved as a new version$/.test(x.words))).toEqual([false, true, false]);
    await undo();
    await fileActs(t.ctx);
    expect(wordText(f.bytes).text).toContain('every counter');
  });
});

describe('the name list', () => {
  test('follows a rename, a move, and a removal, and starts over from a dead marker without emptying', async () => {
    const { t, bob, drive, folders, rt, look, read, home, db } = await working();
    folders.set('F1', 'Reviews');
    await look();
    await read();
    const names = async () => (await home()).all.files.map((f) => `${f.folder ? `${f.folder}/` : ''}${f.name}`).sort();
    expect(await names()).toEqual(['Menu.pdf', 'Rollout.docx', 'Sales.xlsx']);
    await t.json('/api/v1/files/DOC1/view', { headers: bob.headers });
    drive.get('DOC1')!.name = 'Till rollout.docx';
    drive.get('DOC1')!.folder = 'F1';
    drive.delete('PDF3');
    await read();
    expect(await names()).toEqual(['Reviews/Till rollout.docx', 'Sales.xlsx']);
    expect((await home()).opened.map((f) => [f.name, f.folder])).toEqual([['Till rollout.docx', 'Reviews']]);
    rt.dead = true;
    drive.delete('XL!2');
    await read();
    expect(await names()).toEqual(['Reviews/Till rollout.docx']);
    expect((await db.query<{ gap: string | null }>('select gap from drive_marks'))[0]!.gap).toBeNull();
  });

  test('keeps nothing of a person whose tools were switched off', async () => {
    const { t, ada, look, read, word, db } = await working();
    await word('every counter', 'each counter');
    await look();
    await read();
    expect((await db.query('select 1 from drive_files')).length).toBeGreaterThan(0);
    const [s] = await db.query<{ version: number }>("select version from tool_switches where template = 'files'");
    expect((await t.json('/api/v1/switches/files', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ on: false, version: s!.version }) })).status).toBe(200);
    for (const table of ['drive_files', 'drive_marks', 'person_files', 'file_links']) expect([table, await db.query(`select 1 from ${table}`)]).toEqual([table, []]);
  });
});

test("a deck's PowerPoint copy is saved over the same file, and never over a change made in PowerPoint unless its person says so", async () => {
  const { t, bob, p, drive, look, read } = await working();
  const deck = (n: string) => [{ address: 'shop-floor/stock', text: 'title: Stock review\nviews:\n  - { id: deck, kind: deck, title: Stock review, file: pages/deck.md }\n' }, { address: 'shop-floor/stock/pages/deck.md', text: `# Stock review\n\n## Paper\n\n${n} rolls left.\n\n## Ink\n\nTwo boxes left.\n` }];
  await write(t.ctx, p, deck('Nine'), undefined, mcp);
  const made = await t.json('/api/v1/files', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Stock review.pptx', from: 'shop-floor/stock' }) });
  expect(made.status).toBe(201);
  const f = [...drive.values()].at(-1)!;
  const copy = async () => (await t.json('/api/v1/files/copies?document=shop-floor/stock', { headers: bob.headers })).body['deck'] as { id: string; state: string; slides?: number };
  const update = async (over = false) => {
    expect((await t.app.request(`/api/v1/files/copies/${(await copy()).id}/update`, { method: 'POST', headers: { ...bob.headers, 'content-type': 'application/json' }, body: JSON.stringify({ over }) })).status).toBe(202);
    await fileActs(t.ctx);
  };
  await fileActs(t.ctx);
  expect(await copy()).toMatchObject({ state: 'matches' });
  await write(t.ctx, p, deck('Four'), undefined, mcp);
  expect(await copy()).toMatchObject({ state: 'behind', slides: 1 });
  await update();
  expect([f.tag, await copy()]).toMatchObject([2, { state: 'matches' }]);
  await fileActs(t.ctx);
  // A coworker works on the slides in PowerPoint.
  f.was.push(f.bytes);
  f.bytes = new Uint8Array([7]);
  f.tag += 1;
  await update();
  expect([f.tag, f.bytes.length, await copy()]).toMatchObject([3, 1, { state: 'changed' }]);
  await update(true);
  expect([f.tag, await copy()]).toMatchObject([4, { state: 'matches' }]);
  await look();
  await read();
  drive.delete('NEW4');
  await read();
  expect(await copy()).toMatchObject({ state: 'gone' });
});

test('a session of the person’s tools that ended is opened again, once, and the ask goes through', async () => {
  const { t, p, rt, drive } = await working();
  const ask = () => withStore(t.ctx, p, (s) => s.call('read', { path: '/v1.0/me/drive/items/DOC1' }));
  await ask();
  rt.expired = true;
  expect((await ask()).text).toContain(etag('DOC1', drive.get('DOC1')!));
  expect(rt.opened).toBe(2);
});
