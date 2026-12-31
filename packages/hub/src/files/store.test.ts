/** What a person does with a file in their store beside the chat (VAN-5028 points 3 and 7 to 12): find, see, make, change in place, and undo. */
import { describe, expect, test } from 'bun:test';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { changeText, patch, write } from '../text/change.ts';
import { madeThings } from '../text/change-lines.ts';
import { wordText } from '../../../office/src/docx.ts';
import { excelText } from '../../../office/src/xlsx.ts';
import { cellBody, cellChanges } from './cells.ts';
import { ALL_TOOLS, driveWorld, etag } from './fixture.ts';
import { linkId } from './address.ts';
import { fileLinkId } from './link.ts';
import { servedBy } from './preview.ts';
import { fileView, makeFile } from './store.ts';
import { settleModels } from '../testing.ts';
import { FRAME_PATH } from '../web/app-paths.ts';

const mcp = { surface: 'mcp' } as const;

describe('an Excel change as cells', () => {
  test('names each cell whose line changed or went, and none when the sheets change or a shared formula would be set', () => {
    const before = '## Sales\nA1: Counter\nB2: 120.5\nC2: =B2*2 → 241\n\n## Notes\nA1: Call Sam';
    expect(cellChanges(before, '## Sales\nA1: Counter\nB2: 95\nC2: =B2*3\n\n## Notes')).toEqual([
      { sheet: 'Sales', ref: 'B2', value: '95' },
      { sheet: 'Sales', ref: 'C2', value: '=B2*3' },
      { sheet: 'Notes', ref: 'A1' },
    ]);
    expect(cellChanges(before, '## Sales\nA1: Counter')).toBeUndefined();
    expect(cellChanges(before, before.replace('C2: =B2*2 → 241', 'C2: =(shared)'))).toBeUndefined();
    expect([cellBody({ sheet: 'S', ref: 'A1', value: '=SUM(A2:A3)' }), cellBody({ sheet: 'S', ref: 'A1', value: '42' }), cellBody({ sheet: 'S', ref: 'A1', value: 'TRUE' }), cellBody({ sheet: 'S', ref: 'A1', value: "'42" }), cellBody({ sheet: 'S', ref: 'A1' })]).toEqual([
      { formulas: [['=SUM(A2:A3)']] },
      { values: [[42]] },
      { values: [[true]] },
      { values: [["'42"]] },
      { values: [['']] },
    ]);
  });

  test('a changed workbook sets its cells in place, never saving the file over, and the change names its version for the card', async () => {
    const { t, bob, rt, drive } = await driveWorld();
    const read = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    rt.calls.length = 0;
    const r = await write(t.ctx, bob.principal, [{ address: 'files/XL!2', text: read.text.replace('B3: 80', 'B3: 95') }], undefined, mcp);
    expect(r[0]).toMatchObject({ status: 'saved', version: etag('XL!2', drive.get('XL!2')!) });
    expect(rt.calls.filter((c) => c.tool === 'cells').map((c) => [c.inputs.path, c.inputs.body])).toEqual([["/v1.0/me/drive/items/XL!2/workbook/worksheets/Sales/range(address='B3')", { values: [[95]] }]]);
    expect(rt.calls.some((c) => c.tool === 'save')).toBe(false);
    expect(excelText(drive.get('XL!2')!.bytes).text).toContain('B3: 95');
    expect(madeThings(changeText(r).text)).toEqual([{ verb: 'saved', address: 'files/XL!2', version: etag('XL!2', drive.get('XL!2')!), link: 'http://hub.test/files/XL!2' }]);
  });

  test('cells are set only over the version the text was read at', async () => {
    const { t, bob, rt, drive } = await driveWorld();
    const read = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    drive.get('XL!2')!.tag += 1;
    const [r] = await write(t.ctx, bob.principal, [{ address: 'files/XL!2', text: read.text.replace('B3: 80', 'B3: 95') }], undefined, mcp);
    expect(r).toMatchObject({ status: 'refused' });
    expect(r!.message).toContain('changed since it was read');
    expect(rt.calls.some((c) => c.tool === 'cells')).toBe(false);
  });
});

describe('a Word file open somewhere', () => {
  test('is answered as open, with the way to the pane', async () => {
    const { t, bob, rt } = await driveWorld();
    rt.locked = true;
    const [r] = await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], mcp);
    expect(r!.message).toContain('423');
    expect(r!.message).toContain("is made there. Open Sprout's pane in Word or PowerPoint");
  });
});

describe('a new file', () => {
  test('a write to files/new/<name> makes it in the store from its text, answered as created at its own address; a name taken is refused', async () => {
    const { t, bob, drive } = await driveWorld();
    const r = await write(t.ctx, bob.principal, [{ address: 'files/new/Plan.docx', text: '# Plan\nThe shop opens Monday.\n' }], undefined, mcp);
    expect(r[0]).toMatchObject({ status: 'created', address: 'files/NEW4' });
    expect(wordText(drive.get('NEW4')!.bytes).text).toBe('# Plan\nThe shop opens Monday.');
    expect(madeThings(changeText(r).text)).toEqual([{ verb: 'created', address: 'files/NEW4', title: 'Plan.docx', link: 'http://hub.test/files/NEW4' }]);
    const sheet = await write(t.ctx, bob.principal, [{ address: 'files/new/Budget.xlsx', text: '## Costs\nA1: Paper\nB1: 40\n' }], undefined, mcp);
    expect(excelText(drive.get(sheet[0]!.address.slice('files/'.length))!.bytes).text).toBe('## Costs\nA1: Paper\nB1: 40');
    const [taken] = await write(t.ctx, bob.principal, [{ address: 'files/new/Plan.docx', text: 'Again' }], undefined, mcp);
    expect(taken).toMatchObject({ status: 'refused' });
    expect(taken!.message).toContain('already in your store');
    const [odd] = await write(t.ctx, bob.principal, [{ address: 'files/new/notes.txt', text: 'x' }], undefined, mcp);
    expect(odd!.message).toContain('.docx, .xlsx, .pptx, or .pdf');
    await expect(readThing(t.ctx, bob.principal, parseAddress('files/new/Plan.docx'))).rejects.toMatchObject({ status: 404 });
  });

  test('the chat makes an empty file, or saves one dropped from a disk, at the top of the store', async () => {
    const { t, bob, drive, rt } = await driveWorld();
    const made = await t.json('/api/v1/files', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Budget.xlsx' }) });
    expect(made.status).toBe(201);
    expect(made.body['file']).toMatchObject({ name: 'Budget.xlsx', kind: 'excel', address: 'files/NEW4' });
    expect(excelText(drive.get('NEW4')!.bytes).text).toBe('## Sheet1');
    const res = await t.app.request('/api/v1/files?name=Dropped.docx', { method: 'POST', headers: { ...bob.headers, 'content-type': 'application/octet-stream' }, body: Buffer.from(drive.get('DOC1')!.bytes) });
    expect(res.status).toBe(201);
    expect(wordText(drive.get('NEW5')!.bytes).text).toStartWith('# Till 4.2 rollout');
    expect((await t.json('/api/v1/files', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Deck.pptx' }) })).status).toBe(400);
    expect((await t.json('/api/v1/files', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Costs.xlsx', from: 'shop/deck' }) })).status).toBe(400);
     expect(rt.calls.some((c) => c.tool === 'share')).toBe(false);
  });

  test('a deck made into PowerPoint answers a link for its organization, and only a file made to share is shared', async () => {
    const { t, bob, rt } = await driveWorld();
    const deck = await makeFile(t.ctx, bob.principal, 'Deck.pptx', new Uint8Array([1]), { share: true });
    expect(deck.share).toBe(`https://share.example.com/${deck.id}`);
    expect(rt.calls.filter((c) => c.tool === 'share').map((c) => [c.inputs.path, c.inputs.body])).toEqual([[`/v1.0/me/drive/items/${deck.id}/createLink`, { type: 'view', scope: 'organization' }]]);
    const none = await driveWorld(ALL_TOOLS.filter((x) => x.id !== 'files.share'));
    const kept = await makeFile(none.t.ctx, none.bob.principal, 'Deck.pptx', new Uint8Array([1]), { share: true });
    expect(kept.share).toBeUndefined();
    expect(kept.unshared).toContain('an admin adds share');
  });
});

describe('finding and seeing a file', () => {
  test('finds files by name, office files first, and reads a card with the versions its store keeps', async () => {
    const { t, bob, rt, site } = await driveWorld();
    const found = await t.json('/api/v1/files?q=.', { headers: bob.headers });
    expect((found.body['files'] as { name: string }[]).map((f) => f.name)).toEqual(['Rollout.docx', 'Sales.xlsx', 'Menu.pdf']);
    expect(rt.calls[0]!.inputs).toMatchObject({ method: 'POST', path: '/v1.0/search/query', body: { requests: [{ entityTypes: ['driveItem'], from: 0, size: 25 }] } });
    expect((await t.json('/api/v1/files?q=', { headers: bob.headers })).status).toBe(400);
    // The store's search escapes nothing, so a name with a # or a % must be escaped here or its link opens another address.
    site.set('HASH1', { name: 'Order #12 at 50%.docx', tag: 1, bytes: new Uint8Array([1]), was: [] });
    const marked = await t.json('/api/v1/files?q=order', { headers: bob.headers });
    expect((marked.body['files'] as { open: string }[]).map((f) => f.open)).toEqual(['https://shop.example.com/sites/Counters/Shared%20Documents/Order%20%2312%20at%2050%25.docx']);
    await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], mcp);
    const card = await t.json('/api/v1/files/DOC1', { headers: bob.headers });
    expect(card.body).toMatchObject({ file: { name: 'Rollout.docx', kind: 'word', open: 'https://files.example.com/DOC1' }, versions: [{ id: '2.0' }, { id: '1.0' }] });
  });

  test("shows a file by the store's preview, a key handed to this browser alone and kept nowhere, else a PDF copy", async () => {
    const { t, bob, rt } = await driveWorld();
    const res = await t.app.request('/api/v1/files/DOC1/view', { headers: bob.headers });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toMatchObject({ preview: 'https://preview.example.com/DOC1?key=one-time', pdf: '/api/v1/files/DOC1/pdf', file: { open: 'https://files.example.com/DOC1' } });
    const kept = await t.ctx.db.query<{ n: string }>("select count(*)::text as n from audit where details::text like '%one-time%'");
    expect(kept[0]!.n).toBe('0');
    rt.preview = false;
    const plain = await t.json('/api/v1/files/DOC1/view', { headers: bob.headers });
    expect(plain.body['preview']).toBeUndefined();
    const pdf = await t.app.request('/api/v1/files/DOC1/pdf', { headers: bob.headers });
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(await pdf.text()).toStartWith('%PDF-');
    expect(rt.calls.at(-1)!.inputs).toMatchObject({ path: '/v1.0/me/drive/items/DOC1/content', query: { format: 'pdf' } });
  });
});

describe('a link to a file in a page', () => {
  test('is told from a folder, a list, a site page, and any other site', () => {
    const stores = ['https://*.sharepoint.com'];
    const at = 'https://shop.sharepoint.com';
    const files = [`${at}/:w:/s/Counters/EaBc?e=1`, `${at}/:x:/r/sites/Counters/Shared%20Documents/Stock.xlsx?web=1`, `${at}/sites/Counters/_layouts/15/Doc.aspx?sourcedoc=%7B1%7D&file=Stock.xlsx`, `${at}/sites/Counters/Shared%20Documents/Caf\u00e9 plan.docx`];
    expect(files.map((l) => fileLinkId(l, stores))).toEqual(files.map(linkId));
    for (const l of [`${at}/:f:/s/Counters/EaBc`, `${at}/sites/Counters`, `${at}/sites/Counters/SitePages/Home.aspx`, `${at}/sites/Counters/Shared%20Documents/Forms/AllItems.aspx`, 'https://oats.example/Stock.xlsx', 'not a link']) expect([l, fileLinkId(l, stores)]).toEqual([l, undefined]);
  });

  test('shows its file as the reader, names nothing they may not open, and puts nothing on their lists', async () => {
    const { t, ada, bob, rt, db } = await driveWorld().then((w) => ({ ...w, db: w.t.ctx.db }));
    const id = linkId('https://files.example.com/DOC1');
    const glance = () => t.json(`/api/v1/files/${id}/glance`, { headers: bob.headers });
    expect((await glance()).body).toMatchObject({ file: { name: 'Rollout.docx', kind: 'word' }, preview: 'https://preview.example.com/DOC1?key=one-time' });
    expect(await db.query('select 1 from person_files')).toEqual([]);
    rt.deny.add('DOC1');
    expect(await glance()).toMatchObject({ status: 200, body: { closed: true } });
    expect(JSON.stringify((await glance()).body)).toBe('{"closed":true}');
    rt.deny.clear();
    // An admin who looks at the hub as someone never sees that person's file.
    await expect(fileView(t.ctx, { ...bob.principal, viewAs: { by: ada.principal.userId } }, 'DOC1')).rejects.toMatchObject({ status: 403 });
  });

  test('has its card only while the file tools are on, and a switch reaches a page already open', async () => {
    const { t, ada, bob } = await driveWorld();
    const frame = () => t.json(FRAME_PATH, { headers: bob.headers });
    // The first load asks for the reader's Inbox row; a frame has a version once the row is there.
    await frame();
    await settleModels(t.ctx);
    const on = (await frame()).body;
    expect(on['files']).toEqual(['https://*.example.com']);
    const [s] = await t.ctx.db.query<{ version: number }>("select version from tool_switches where template = 'files'");
    await t.json('/api/v1/switches/files', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ on: false, version: s!.version }) });
    const off = (await frame()).body;
    expect([off['files'], typeof on['tag'], off['tag'] === on['tag']]).toEqual([undefined, 'string', false]);
  });
});

describe("a file's page", () => {
  test("may frame the store's previews and the hub's PDF copy from any page the app opened at, and no other site; a preview from elsewhere is never shown", async () => {
    const { t, bob } = await driveWorld();
    for (const path of ['/files/DOC1', '/library']) {
      const policy = (await t.app.request(path, { headers: bob.headers })).headers.get('content-security-policy');
      expect(policy).toContain("; frame-src 'self' https://*.example.com;");
      expect(policy).toContain("frame-ancestors 'none'");
    }
    expect((await t.app.request('/api/v1/files/DOC1/pdf', { headers: bob.headers })).headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    const store = ['https://*.sharepoint.com'];
    expect(['https://shop-my.sharepoint.com/embed?key=1', 'http://shop.sharepoint.com/', 'https://sharepoint.com.example.com/', 'https://evilsharepoint.com/', 'no link'].map((l) => servedBy(store, l))).toEqual([true, false, false, false, false]);
  });
});

describe("Sprout's write through a plain HTTP call", () => {
  test('answers what its card is drawn from: a file saved, a cell set, and a file made, by any route', async () => {
    const { t, bob, drive } = await driveWorld();
    // The gate hands the hub's answer on as its status line and its body.
    const call = async (path: string, body: unknown) => {
      const res = await t.app.request(path, { method: 'POST', headers: { ...bob.headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return madeThings(`${res.status} OK\n${await res.text()}`);
    };
    const text = async (id: string) => (await readThing(t.ctx, bob.principal, parseAddress(`files/${id}`))).text;
    const saved = (id: string) => ({ verb: 'saved' as const, address: `files/${id}`, version: etag(id, drive.get(id)!), link: `http://hub.test/files/${encodeURIComponent(id)}` });
    const save = (address: string, words: string) => call('/api/v1/text/write', { writes: [{ address, text: words }] });
    expect(await save('files/DOC1', (await text('DOC1')).replace('every counter', 'each counter'))).toEqual([saved('DOC1')]);
    expect(await save('files/XL!2', (await text('XL!2')).replace('B3: 80', 'B3: 95'))).toEqual([saved('XL!2')]);
    expect(await save('files/new/Plan.docx', '# Plan')).toEqual([{ verb: 'created', address: 'files/NEW4', title: 'Plan.docx', link: 'http://hub.test/files/NEW4' }]);
    expect(await call('/api/v1/files', { name: 'Budget.xlsx' })).toEqual([{ verb: 'created', address: 'files/NEW5', title: 'Budget.xlsx', link: 'http://hub.test/files/NEW5' }]);
    expect(await call('/api/v1/files/DOC1/restore', { version: '1.0', expected: etag('DOC1', drive.get('DOC1')!) })).toEqual([saved('DOC1')]);
  });
});

describe('undo', () => {
  test("puts the version before a change back, only while the file holds the version that change saved", async () => {
    const { t, bob, drive } = await driveWorld();
    const [r] = await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], mcp);
    const stale = await t.json('/api/v1/files/DOC1/restore', { method: 'POST', headers: bob.headers, body: JSON.stringify({ version: '1.0', expected: '"{DOC1},1"' }) });
    expect(stale.status).toBe(409);
    const undone = await t.json('/api/v1/files/DOC1/restore', { method: 'POST', headers: bob.headers, body: JSON.stringify({ version: '1.0', expected: r!.version }) });
    expect(undone.status).toBe(200);
    expect(wordText(drive.get('DOC1')!.bytes).text).toContain('every counter');
    expect((await t.json('/api/v1/files/DOC1/restore', { method: 'POST', headers: bob.headers, body: JSON.stringify({ version: '9.0', expected: etag('DOC1', drive.get('DOC1')!) }) })).status).toBe(400);
  });
});
