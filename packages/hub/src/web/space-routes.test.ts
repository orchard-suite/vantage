/** A space's own pages (VAN-5017): the Overview, its records, its standard and an exception, and the old tab links that lead there. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { frameOf, pageModel, settleModels, testApp, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';

describe("a space's pages", () => {
  let t: TestApp;
  let ada: { headers: Record<string, string> };
  let exception = '';
  const get = (path: string) => t.app.request(path, { headers: ada.headers });
  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    const blake = await t.bearer('blake');
    const send = async (method: string, path: string, body?: unknown, headers = ada.headers): Promise<Record<string, unknown>> => (await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })).body;
    await send('POST', '/workspaces', { name: 'Beacon' });
    await send('PUT', '/scopes', { source: 'hub', scopes: [{ id: 'acme', name: 'Acme', kind: 'organization' }, { id: 'platform', name: 'Platform', kind: 'team', parent: 'acme', steward: 'ada@example.com' }], workspaces: { beacon: 'platform' } });
    await send('POST', '/workspaces/beacon/grants', { role: 'author', subjectKind: 'user', subjectId: blake.principal.userId });
    await send('POST', '/workspaces/beacon/documents', { name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
    for (const title of ['Held by Ada', 'Held by Blake', 'Nobody holds it']) await send('PUT', '/items', { kind: 'BCN', title });
    await send('POST', '/items/BCN-1/hold', { person: 'me' });
    await send('POST', '/items/BCN-2/hold', { person: 'me' }, blake.headers);
    await send('POST', '/items/BCN-2/move', { to: 'doing' }, blake.headers);
    await send('POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
    const base = { decidedOn: '2026-11-20', context: 'Why.', consequences: 'What follows.' };
    await send('POST', '/registries/BEA/decisions', { ...base, category: 3, title: 'Releases are signed', decision: 'A release carries a signed proof.', deciders: ['ada@example.com'], position: { line: 'Every release carries a signed proof', binding: 'must', binds: ['systems'] } });
    await send('POST', '/registries/BEA/decisions', { ...base, category: 3, title: 'Runs log their cost', decision: 'Every run logs its cost.', deciders: ['ada@example.com'], position: { line: 'Every run logs its cost against its item', binding: 'should', binds: ['agents'] } });
    await send('POST', '/registries/BEA/decisions', { ...base, category: 1, status: 'proposed', owner: 'ada@example.com', title: 'Runs show their spend', decision: 'Each run shows its spend.', position: { line: 'Each run shows its spend beside its budget', binding: 'should', binds: ['agents'] } }, blake.headers);
    await createWorker(t.ctx).drain();
    const asked = (await send('POST', '/text/write', { writes: [{ address: 'exceptions', text: '---\nline: BEA-3001\ncovers:\n  scope: platform\nsafeguard: The pipeline checks the proof first.\nends: 2099-01-31\n---\n\nThe signer is down for a week.\n' }] }, blake.headers)) as { results: { message: string }[] };
    exception = /exceptions\/(\d+)/.exec(asked.results[0]!.message)![1]!;
    // The counts are what a worker keeps from the feed (VAN-3123).
    await settleModels(t.ctx);
  }, 60_000);

  test('a space opens on its Overview: a drafted story, what is next, decided, and its docs', async () => {
    const m = await pageModel(t, '/w/beacon', ada.headers, 'room');
    expect(m.node).toBe('room');
    expect(m.view.hasWork).toBe(true);
    // It serves no program and its owner set nothing, so it has no word and a drafted story.
    expect(m.view.health).toEqual({ story: [{ text: 'Nothing shipped in two weeks' }, { text: '. ' }, { text: '1 is next.' }], edit: true });
    // Next is work not started that nobody holds; Ada holds BCN-1, and BCN-2 is under way.
    expect([m.view.room.next.map((r) => r.key), m.view.room.nextTotal, m.view.room.ordered]).toEqual([['BCN-3'], 1, false]);
    expect(m.view.room.review).toBeUndefined();
  });

  test('its owner says how it is going; an author who is not the owner may not', async () => {
    const patch = (body: unknown, headers = ada.headers) => t.json('/api/v1/workspaces/beacon', { method: 'PATCH', headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify(body) });
    const blake = await t.bearer('blake');
    expect((await patch({ settings: { status: { word: 'watch' } } }, blake.headers)).status).toBe(403);
    expect((await patch({ settings: { status: { word: 'watch', story: 'The signer is down, so releases wait.' } } })).status).toBe(200);
    const set = (await pageModel(t, '/w/beacon', ada.headers, 'room')).view.health;
    expect([set.word, set.story, set.set?.by, set.set?.story]).toEqual(['watch', [{ text: 'The signer is down, so releases wait.' }], 'ada@example.com', true]);
    expect((await pageModel(t, '/w/beacon', blake.headers, 'room')).view.health.edit).toBe(false);
    // Clearing the story keeps the word and brings back the draft; clearing both brings back all of it.
    await patch({ settings: { status: { story: null } } });
    const word = (await pageModel(t, '/w/beacon', ada.headers, 'room')).view.health;
    expect([word.word, word.set?.story, word.story.at(-1)]).toEqual(['watch', false, { text: '1 is next.' }]);
    await patch({ settings: { status: { word: null } } });
    expect((await pageModel(t, '/w/beacon', ada.headers, 'room')).view.health.set).toBeUndefined();
  });

  test('every count of a space comes from one place, so the panel and the pages agree', async () => {
    const records = (await pageModel(t, '/w/beacon/records', ada.headers, 'records')).view.list!;
    const panel = (await frameOf(t, ada.headers)).shell.spaces['beacon']!;
    // Its own kind, and the Tasks and Work lists the hub gave it (VAN-3133, VAN-3135).
    expect(panel.kinds.map((k) => [k.address, k.count])).toEqual([['beacon/beacon-roadmap-kind', 3], ['beacon/tasks', 0], ['beacon/work', 0]]);
    expect(panel.registries.map((r) => [r.prefix, r.count])).toEqual([['BEA', 3]]);
    expect(records.count).toBe('3 records in 2 categories');
    const room = (await pageModel(t, '/w/beacon', ada.headers, 'room')).view.room;
    expect([room.total, room.counts]).toEqual([3, { 'not-started': 2, 'in-progress': 1 }]);
    // A kind's definition is setup, never one of the space's documents.
    expect((await pageModel(t, '/w/beacon', ada.headers, 'room')).view.docsTotal).toBe(0);
  });

  test('the records list puts what waits on the reader first, with its ruling, and keeps old links', async () => {
    const list = (await pageModel(t, '/w/beacon/records', ada.headers, 'records')).view.list!;
    expect(list.waiting.map((r) => [r.ref, r.rule])).toEqual([['BEA-1001', true]]);
    expect(list.waiting[0]!.tags).toContainEqual({ pill: 'Proposed, needs your approval', tone: 'warn' });
    expect(list.groups.flatMap((g) => g.rows.map((r) => r.ref))).toContain('BEA-3001');
    const old = await get('/w/beacon?tab=decisions&status=accepted');
    expect(old.status).toBe(302);
    expect(old.headers.get('location')).toBe('/w/beacon/records?status=accepted');
    expect((await pageModel(t, '/w/beacon/records?status=accepted', ada.headers, 'records')).view.list!.waiting).toEqual([]);
  });

  test('a record says what it changes in the standard and rules from a bar at its foot', async () => {
    const m = (await pageModel(t, '/w/beacon/decisions/BEA-1001', ada.headers, 'record')).view;
    expect(m.changes?.title).toBe('What changes if you accept');
    expect(m.changes?.line).toMatchObject({ binding: 'should', text: 'Each run shows its spend beside its budget', add: true });
    expect(m.ruling).toMatchObject({ bold: 'You decide this record.', forOwner: false });
  });

  test('the standard lists each line with its binding word and record, and an exception has its own page', async () => {
    const std = (await pageModel(t, '/w/beacon/standard', ada.headers, 'standard')).view;
    const line = std.areas.flatMap((a) => a.lines).find((l) => l.line === 'Every release carries a signed proof')!;
    expect(line.binding).toBe('must');
    expect(line.marks[0]).toMatchObject({ key: 'BEA-3001', href: '/w/beacon/decisions/BEA-3001' });
    expect((await frameOf(t, ada.headers)).shell.spaces['beacon']!.standard).toBeGreaterThan(0);
    const exc = await pageModel(t, `/w/beacon/standard/exceptions/${exception}`, ada.headers, 'exception');
    expect(exc.view.title).toBe('An exception to: Every release carries a signed proof');
    expect(exc.view.state.text).toBe('Waiting for the area lead');
    expect(exc.view.why?.html).toContain('The signer is down for a week.');
    expect(exc.node).toBe('standard');
    expect((await get('/w/beacon/standard/exceptions/999')).status).toBe(404);
  });

  test('an unknown part of a space leads back to its Room', async () => {
    const res = await get('/w/beacon?tab=nope');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/w/beacon');
  });

  test('the records header says who rules them, and J and K step through the list and from record to record', async () => {
    const list = (await pageModel(t, '/w/beacon/records', ada.headers, 'records')).view.list!;
    expect(list.ruledBy?.title).toStartWith('By ');
    expect(list.ruledBy?.text).toStartWith('Approved by ');
    const rec = await pageModel(t, '/w/beacon/decisions/BEA-3002', ada.headers, 'record');
    expect(rec.view.steps?.prev).toMatch(/^\/w\/beacon\/decisions\/BEA-[0-9]+$/);
    expect(rec.actions?.map((a) => a.label)).toContain('Previous record (K)');
  });

  test('the standard compares its edition with an earlier one, line by line', async () => {
    expect((await pageModel(t, '/w/beacon/standard', ada.headers, 'standard')).view.compare.map((c) => c.label)).toEqual(['With version 1']);
    const cmp = (await pageModel(t, '/w/beacon/standard?compare=1', ada.headers, 'standard')).view.diff!;
    expect(cmp.title).toBe('Version 2 against version 1');
    expect(cmp.rows).toContainEqual(expect.objectContaining({ change: 'added', word: 'Added', after: expect.objectContaining({ line: 'Every run logs its cost against its item' }) }));
  });
});
