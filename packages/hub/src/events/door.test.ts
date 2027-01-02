/** The event door files a request from one CloudEvent, after checking its sender (VAN-3029, Orchard decision 1008 point 4). */
import { describe, expect, test } from 'bun:test';
import { TEST_MODULE_ROLE, world } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { CatalogSettingSchema, setScopeSetting } from '../scopes/setting.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { connectorIn } from '../sources/repo.ts';
import { findItem, findReadable } from '../tracking/access.ts';
import { cardOf, notes } from '../tracking/read.ts';
import { logOf } from '../tracking/public-view.ts';
import { createWorker } from '../worker/loop.ts';
import { parseCloudEvent } from './envelope.ts';
import { createHash } from 'node:crypto';
import { ask as questionOn } from '../tracking/questions.ts';
import { link, move, note, put, watch } from '../tracking/write.ts';
import { retractNote } from '../tracking/note-fix.ts';
import { gitConnector, type Connector } from '@vantage/connectors';

const ASKS = `title: Shop requests
kind:
  prefix: ASK
  name: Shop requests
  base: request
  labels: [{ name: offering, type: text }, { name: way, type: choice, choices: [ask_us, talk_to_us] }, { name: page, type: text }, { name: version, type: text }]
  types:
    - { name: question, nature: question, hint: You want an answer. }
    - { name: idea, nature: change, hint: You want it changed., open: true }
    - { name: feedback, title: Feedback, nature: problem, hint: Something to say about a page of the shop., asks: [page, version] }
views: []
`;
const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A team space of the admin's with the ASK and SW kinds, the Shop scope, Bob, and the Forms app registered to file ASK. */
const formsApp = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  await t.bearer('bob');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...admin.headers }, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/code`, { method: 'PUT', headers: { 'idempotency-key': crypto.randomUUID(), ...admin.headers }, body: JSON.stringify({ code: 'SHOP' }) })).status).toBe(200);
  for (const yaml of [ASKS, WORK]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, admin.principal.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'admin@example.com', facets: [], profile: {}, topics: {} }]);
  expect((await t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'forms-client', name: 'Forms', workspace: ws.slug, kinds: ['ASK'] }) })).status).toBe(200);
  return {};
});

async function seeded() {
  const t = await formsApp();
  const admin = await t.bearer('admin', { admin: true });
  const bob = await t.bearer('bob');
  const forms = await t.connector('forms-client', { roles: [TEST_MODULE_ROLE] });
  const send = (headers: Record<string, string>, event: unknown) => t.json('/api/v1/events', { method: 'POST', headers: { ...headers, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify(event) });
  const event = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({ specversion: '1.0', id: 'evt-1', source: 'app:forms-client', type: 'vantage.request.filed', time: '2026-12-01T10:00:00Z', datacontenttype: 'application/json', ...over, data: { title: 'A refund page for card payments', body: 'Shoppers ask for refunds by email today.', scope: 'shop', asker: 'bob@example.com', ...data } });
  const filed = async () => (await t.ctx.db.query<{ n: number }>("select count(*)::int as n from items where key like 'SHOP-%'"))[0]!.n;
  return { t, admin, bob, forms, send, event, filed };
}

describe('the event door', () => {
  test('a registered app files a request for a person of the hub, once per event, with the labels its kind declares', async () => {
    const { t, admin, bob, forms, send, event, filed } = await seeded();
    const first = await send(forms, event());
    expect(first.status).toBe(201);
    expect(first.body['key']).toBe('SHOP-1');
    const f = await findItem(t.ctx, admin.principal, 'SHOP-1');
    expect(f.item).toMatchObject({ title: 'A refund page for card payments', state: 'new', scope: 'shop', askerId: bob.principal.userId });
    const again = await send(forms, event());
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: 'repeat', key: 'SHOP-1' });
    expect(await filed()).toBe(1);

    // A request carries the labels its kind declares, and a label the kind lacks files nothing.
    const labelled = await send(forms, event({ id: 'evt-2' }, { labels: { offering: 'refunds', way: 'ask_us' } }));
    expect(labelled.status).toBe(201);
    expect((await findItem(t.ctx, admin.principal, labelled.body['key'] as string)).item.labels).toMatchObject({ offering: 'refunds', way: 'ask_us' });
    // One that names its type is held to what the type asks.
    const typed = await send(forms, event({ id: 'evt-4' }, { labels: { type: 'question', offering: 'refunds' } }));
    expect(typed.status).toBe(400);
    expect(typed.body['error']).toContain('type question asks no labels');
    const stray = await send(forms, event({ id: 'evt-3' }, { labels: { colour: 'red' } }));
    expect(stray.status).toBe(400);
    expect(stray.body['error']).toContain('has no label colour');
    expect(await filed()).toBe(2);
    // The page says which product it came through, and by mail when the product says they asked by mail (VAN-5039).
    expect((await send(forms, event({ id: 'evt-4' }, { by: 'mail' }))).status).toBe(201);
    const how = async (key: string) => (await cardOf(t.ctx, admin.principal, await findItem(t.ctx, admin.principal, key))).filing?.how;
    expect([await how('SHOP-1'), await how('SHOP-3')]).toEqual(['through Forms', 'by mail']);
  });

  test('an app files only for an asker who files into the space (VAN-2027)', async () => {
    const { t, admin, forms, send, event, filed } = await seeded();
    const ws = (await t.ctx.db.query<{ workspace_id: string; slug: string; id: string }>("select f.workspace_id, w.slug, f.id from filers f join workspaces w on w.id = f.workspace_id where f.subject_kind = 'org'"))[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/grants/${ws.id}`, { method: 'DELETE', headers: admin.headers })).status).toBe(204);
    const refused = await send(forms, event());
    expect(refused.status).toBe(403);
    expect(refused.body['error']).toContain('the person this request is for may not file requests into');
    expect(await filed()).toBe(0);
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/members`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'filer' }] }) })).status).toBe(200);
    expect((await send(forms, event())).status).toBe(201);
  });

  test('nothing is filed for a sender of the wrong source, registration, or kind, an unknown asker or scope, or an event that is not CloudEvents 1.0', async () => {
    const { t, admin, forms, send, event, filed } = await seeded();
    // An event that names another sender is refused, whoever signs it.
    const spoofed = await send(forms, event({ source: 'app:billing-client' }));
    expect(spoofed.status).toBe(403);
    expect(spoofed.body['error']).toContain('this app sends as app:forms-client');
    // A person's token carries a person's authority, and a person files with a put.
    expect((await send(admin.headers, event())).status).toBe(403);
    // A client no admin registered is no sender at all.
    const stranger = await t.connector('stranger-client', { roles: [TEST_MODULE_ROLE] });
    expect((await send(stranger, event({ source: 'app:stranger-client' }))).status).toBe(403);
    // A kind the app does not work.
    expect((await send(forms, event({ id: 'evt-2' }, { kind: 'SW' }))).status).toBe(403);
    // An asker whose account is disabled, a scope that is not in the tree, or an event that is not CloudEvents 1.0.
    await t.ctx.db.query("update users set disabled_at = now() where email = 'bob@example.com'");
    expect((await send(forms, event({ id: 'e1' }))).status).toBe(422);
    await t.ctx.db.query("update users set disabled_at = null where email = 'bob@example.com'");
    expect((await send(forms, event({ id: 'e2' }, { scope: 'nowhere' }))).status).toBe(400);
    const old = await send(forms, event({ id: 'e3', specversion: '0.3' }));
    expect(old.status).toBe(400);
    expect(old.body['error']).toContain('not a CloudEvents 1.0 event');
    expect((await send(forms, event({ id: 'e4', type: 'vantage.item.moved' }))).status).toBe(400);
    expect(await filed()).toBe(0);
  });
});

/** The same space on a hub whose renderer reads each file as the words its test gives. */
async function feedback(words: (type: string) => Response, env: Record<string, string> = { SLIDE_RENDERER_URL: 'http://renderer.test' }) {
  const t = await formsApp({ env, fetch: (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== 'http://renderer.test/read') throw new Error(`no ${String(url)} here`);
    return words(new Headers(init?.headers).get('content-type')!);
  }) as typeof fetch });
  const admin = await t.bearer('admin', { admin: true });
  const forms = await t.connector('forms-client', { roles: [TEST_MODULE_ROLE] });
  const send = (id: string, data: Record<string, unknown>) => t.json('/api/v1/events', { method: 'POST', headers: { ...forms, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: 'app:forms-client', type: 'vantage.request.filed', data: { title: 'The refund button does nothing', scope: 'shop', asker: 'bob@example.com', labels: { type: 'feedback', page: 'https://shop.example.com/refunds', version: '4.2.0' }, ...data } }) });
  const card = async (key: string) => (await t.json(`/api/v1/items/${key}`, { headers: admin.headers })).body['card'] as Record<string, unknown>;
  /** Everything the hub holds about the request and its files, as one text: the rows, the jobs, and the stored bytes. */
  const stored = async () => {
    const rows = await Promise.all(['item_rows', 'item_events', 'item_bodies', 'item_files', 'item_event_keys', 'notifications', 'jobs', 'job_history'].map((table) => t.ctx.db.query(`select row_to_json(x)::text as row from ${table} x`)));
    const blobs = await Promise.all((await t.ctx.blob.list('')).filter((k) => /^(held|items)\//.test(k)).map(async (k) => Buffer.from((await t.ctx.blob.get(k))!).toString('latin1')));
    return JSON.stringify(rows) + blobs.join('\n');
  };
  const files = async () => t.ctx.db.query<{ name: string; content_type: string }>('select name, content_type from item_files order by name');
  const held = () => t.ctx.blob.list('held/');
  const run = () => createWorker(t.ctx).drain();
  return { t, send, card, stored, files, held, run };
}
const b64 = (bytes: string | Uint8Array): string => Buffer.from(bytes as string).toString('base64');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54]);
const TOKEN = `ghp_${'A1b2C3d4E5'.repeat(4)}`;

describe('feedback an app sends for the person signed in to it', () => {
  test('is filed for a person the hub knows only by an address, with the page and version its type asks', async () => {
    const { t, send, card } = await feedback(() => Response.json({ text: '' }));
    const sent = await send('f1', { asker: 'Carol@example.com' });
    expect(sent.status).toBe(201);
    expect(await card(sent.body['key'] as string)).toMatchObject({ labels: { type: 'feedback', page: 'https://shop.example.com/refunds', version: '4.2.0' } });
    // The same address asks again: one person, not two.
    expect((await send('f2', { asker: 'carol@example.com' })).status).toBe(201);
    const people = await t.ctx.db.query<{ id: string; pending: boolean }>("select id, pending_since is not null as pending from users where email = 'carol@example.com'");
    expect(people).toEqual([{ id: people[0]!.id, pending: true }]);
    expect(await t.ctx.db.query('select distinct asker_id from item_rows')).toEqual([{ asker_id: people[0]!.id }]);
  });

  test('no secret in its words or its files is ever stored, and the team is told the kind of each', async () => {
    const { t, send, card, stored, files, held, run } = await feedback((type) => (type === 'image/png' ? Response.json({ text: `remote: ${TOKEN}` }) : Response.json({ text: 'Refunds, page 1' })));
    const data = { title: 'My password: hunter22 is refused', body: `I ran it with ${TOKEN}.`, labels: { type: 'feedback', page: 'https://shop.example.com/reset?token=correcthorse', version: '4.2.0' }, files: [{ name: 'shot.png', data: b64(PNG) }, { name: 'log.txt', data: b64('start\nDB_PASSWORD=correcthorse\nend') }, { name: 'refund.pdf', data: b64('%PDF-1.7 a refund') }] };
    const sent = await send('f1', data);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ secrets: ['a password', 'a GitHub token', 'a token'], files: 3 });
    const key = sent.body['key'] as string;
    // Until its sweep, a file is on no item.
    expect(await files()).toEqual([]);
    expect(await held()).toHaveLength(3);
    await run();
    expect(await files()).toEqual([{ name: 'log.txt', content_type: 'text/plain' }, { name: 'refund.pdf', content_type: 'application/pdf' }]);
    // Its asker sent them, so its asker reads them.
    expect(await t.ctx.db.query("select distinct data ->> 'audience' as audience from item_events where type = 'attached'")).toEqual([{ audience: 'public' }]);
    expect(await held()).toEqual([]);
    const all = await stored();
    expect(['hunter22', TOKEN, 'correcthorse'].filter((s) => all.includes(s))).toEqual([]);
    expect(all).toContain('start\nDB_PASSWORD=[masked secret]\nend');
    const secrets = (await card(key))['secrets'];
    expect(secrets).toContain('cut a password, a GitHub token and a token out of the words sent');
    expect(secrets).toContain('cut a password out of log.txt');
    expect(secrets).toContain('deleted shot.png: it shows a GitHub token');
    // The event sent again files, holds, and says nothing more.
    const events = (await t.ctx.db.query('select 1 from item_events')).length;
    expect((await send('f1', data)).status).toBe(200);
    await run();
    expect(await held()).toEqual([]);
    expect((await t.ctx.db.query('select 1 from item_events')).length).toBe(events);
  });

  test('a file nothing could read for secrets is deleted, and the item says which and why', async () => {
    const { t, send, card, files, held, run } = await feedback((type) => (type === 'application/pdf' ? Response.json({ error: 'it is locked' }, { status: 422 }) : new Response('down', { status: 503 })));
    const gif = new Uint8Array([...Buffer.from('GIF89a'), 1, 0, 1, 0, 0, 0, 0, ...[1, 2].flatMap(() => [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 0]), 0x3b]);
    const sent = await send('f1', { files: [{ name: 'locked.pdf', data: b64('%PDF-1.7') }, { name: 'app.zip', data: b64(new Uint8Array([0x50, 0x4b, 3, 4, 0])) }, { name: 'clip.gif', data: b64(gif) }, { name: 'shot.png', data: b64(PNG) }] });
    // A renderer that is down is tried again; the last try gives the file up.
    for (let i = 0; i < 5; i++) {
      await run();
      await t.ctx.db.query("update jobs set run_at = now() where kind = 'file-sweep'");
    }
    expect(await files()).toEqual([]);
    expect(await held()).toEqual([]);
    const secrets = (await card(sent.body['key'] as string))['secrets'];
    for (const said of ['deleted locked.pdf: it could not be read', 'deleted app.zip: only a picture', 'deleted clip.gif: a moving picture', 'deleted shot.png: it could not be read']) expect(secrets).toContain(said);
  });

  test('a request whose files are too many, too large, or not base64 files nothing', async () => {
    const { t, send } = await feedback(() => Response.json({ text: '' }));
    const file = { name: 'a.txt', data: b64('words') };
    expect((await send('f1', { files: Array(6).fill(file) })).status).toBe(400);
    expect((await send('f2', { files: [{ name: 'a.txt', data: 'not base64!' }] })).status).toBe(400);
    expect((await send('f3', { files: [{ name: 'a.txt', data: b64(new Uint8Array(10 * 1024 ** 2 + 1)) }] })).status).toBe(400);
    expect(await t.ctx.db.query('select 1 from item_rows')).toEqual([]);
  });
});

/** A forwarder app and a git connector that reads shop/web on main from the hub. */
const forwarder = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: admin.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config: { repositories: ['shop/web'], branch: 'main' }, clientId: 'c-git' }) })).status).toBe(201);
  await t.ctx.db.query('update sources set every_minutes = 60, enabled = true, approval = \'approved\'');
  expect((await t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'fwd', name: 'Forwarder', workspace: ws.slug, kinds: [] }) })).status).toBe(200);
  return {};
}, { connectors: [gitConnector as Connector] });

/** The Shop's requests on a hub joined to a Dispatch that keeps what it is sent and holds one text file; the space takes mail at desk+shop@example.com. */
async function answered(o: { readonly refuses?: string; readonly refusesMail?: true } = {}) {
  type Notice = { readonly key: string; readonly title: string; readonly text: string; readonly to: readonly { readonly person: string }[]; readonly reply?: { readonly token: string } };
  const notices: Notice[] = [];
  const sets: string[][] = [];
  const held = `The till printed ${TOKEN} on it.`;
  const t = await formsApp({
    env: { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'tok', DISPATCH_CLIENT_ID: 'dispatch-client' },
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      const { pathname } = new URL(String(url));
      if (pathname === '/v1/answers/a1/files/0') return new Response(held);
      const body = JSON.parse(String(init?.body)) as Notice & { addresses?: string[] };
      if (pathname === '/v1/addresses') {
        if (o.refuses) return Response.json({ error: o.refuses }, { status: 409 });
        sets.push(body.addresses!);
        return Response.json({ addresses: body.addresses!.length });
      }
      if (o.refusesMail && (body as { kind?: string }).kind === 'vantage.request_note') return Response.json({ error: 'no' }, { status: 400 });
      notices.push(body);
      return Response.json({ messages: 1 });
    }) as typeof fetch,
  });
  const admin = await t.bearer('admin', { admin: true });
  const bob = await t.bearer('bob');
  const { slug } = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where name = 'Shop'"))[0]!;
  expect((await t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'dispatch-client', name: 'Dispatch', workspace: slug, kinds: [] }) })).status).toBe(200);
  const setMail = (mail: string | null, by = admin) => t.json(`/api/v1/workspaces/${slug}`, { method: 'PATCH', headers: by.headers, body: JSON.stringify({ settings: { mail } }) });
  const dispatch = await t.connector('dispatch-client', { roles: [TEST_MODULE_ROLE] });
  let n = 0;
  const send = (type: 'reply' | 'mail', data: Record<string, unknown>, id = `a${n++}`, by = { headers: dispatch, client: 'dispatch-client' }) =>
    t.json('/api/v1/events', { method: 'POST', headers: { ...by.headers, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: `app:${by.client}`, type: `dispatch.${type}.received`, time: '2026-12-01T10:00:00Z', actor: 'person:bob@example.com', authority: 'app:dispatch-client', cause: 'mail', data: { medium: 'email', from: 'Bob@example.com', vouched: true, text: 'Card.', files: [], ...data } }) });
  /** The newest notice to someone, once every one of theirs has gone out. */
  const last = async (email: string): Promise<Notice> => {
    for (let i = 0; i < 5_000 && (await t.ctx.db.query("select 1 from notifications where user_id is not null and kind in ('request', 'mention') and delivered = '[]'::jsonb limit 1")).length; i++) await new Promise((r) => setImmediate(r));
    return notices.filter((x) => x.to.some((p) => p.person === email)).at(-1)!;
  };
  /** What was said on a request, in order, by whom. */
  const said = (key: string) => t.ctx.db.query<{ type: string; by: string; text: string; audience: string | null }>("select e.type, e.actor_id as by, coalesce(e.data ->> 'text', e.data ->> 'name') as text, e.data ->> 'audience' as audience from item_events e join item_rows i on i.id = e.item_id where i.key = $1 and e.type in ('noted', 'answered', 'attached', 'moved') order by e.position", [key]);
  const ask = async () => {
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'A refund page', labels: { type: 'idea' } }, 'r1');
    return 'SHOP-1';
  };
  const file = { name: 'receipt.txt', type: 'text/plain', size: held.length, sha256: createHash('sha256').update(held).digest('hex'), path: '/v1/answers/a1/files/0' };
  return { t, admin, bob, slug, setMail, send, last, said, ask, file, notices, sets, forms: { headers: await t.connector('forms-client', { roles: [TEST_MODULE_ROLE] }), client: 'forms-client' } };
}

describe('what a person sends back', () => {
  test('a reply is lost, lands twice, moves the request, or keeps its token in the clear', async () => {
    const { t, admin, bob, send, last, said, ask, file } = await answered();
    const key = await ask();
    await questionOn(t.ctx, admin.principal, key, 'Card or cash?', 'q1', { header: 'Card or cash', words: true, why: 'We build one first.' });
    const { reply } = await last('bob@example.com');
    expect(JSON.stringify(await t.ctx.db.query('select * from reply_tokens'))).not.toContain(reply!.token);

    // It answers what the notice asked, once, with its file read for secrets.
    const took = await send('reply', { token: reply!.token, files: [file] }, 'once');
    expect(took).toMatchObject({ status: 202, body: { event: 'taken', key } });
    expect((await send('reply', { token: reply!.token, files: [file] }, 'once')).status).toBe(202);
    await createWorker(t.ctx).drain();
    const who = bob.principal.userId;
    expect(await said(key)).toEqual([
      { type: 'answered', by: who, text: 'Card.', audience: null },
      { type: 'attached', by: who, text: 'receipt.txt', audience: 'public' },
    ]);
    const blob = (await t.ctx.db.query<{ blob_key: string }>('select blob_key from item_files'))[0]!.blob_key;
    expect(new TextDecoder().decode((await t.ctx.blob.get(blob))!)).toBe('The till printed [masked secret] on it.');

    // The question is closed, so more words on the same notice are a public note, and the request has not moved.
    expect((await send('reply', { token: reply!.token, text: `Use ${TOKEN}` })).status).toBe(202);
    expect((await said(key)).at(-1)).toEqual({ type: 'noted', by: who, text: 'Use [masked secret]', audience: 'public' });
    expect((await findItem(t.ctx, admin.principal, key)).item.state).toBe('new');

    // Whether it is solved takes a clear yes or no: thanks are a note, and a no opens it again.
    await move(t.ctx, admin.principal, key, { to: 'resolved', note: 'It is on the site.' }, 'm1');
    const { token } = (await last('bob@example.com')).reply!;
    const state = async () => (await findItem(t.ctx, admin.principal, key)).item.state;
    expect((await send('reply', { token, text: 'No problem, and thanks.' })).status).toBe(202);
    expect([(await said(key)).at(-1)!.type, await state()]).toEqual(['noted', 'resolved']);
    expect((await send('reply', { token, text: 'No. It keeps my money.' })).status).toBe(202);
    expect(await state()).toBe('new');
  });

  test('a reply to what only the team reads is shown to the asker, or lands outside its talk', async () => {
    const { t, admin, send, last, said, ask, slug } = await answered();
    const cy = await t.bearer('cy');
    await t.ctx.db.query(`update users set notify = '{"mention": "email"}' where email = 'cy@example.com'`);
    expect((await t.json(`/api/v1/workspaces/${slug}/members`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'author' }] }) })).status).toBe(200);
    const key = await ask();
    await note(t.ctx, admin.principal, key, `The till vendor is late again, <@${cy.principal.userId}>?`, 'n1');
    const token = (await last('cy@example.com')).reply!.token;
    expect((await send('reply', { token, from: 'cy@example.com', text: 'Two weeks late.' })).body['event']).toBe('taken');
    expect((await said(key)).at(-1)).toMatchObject({ by: cy.principal.userId, text: 'Two weeks late.', audience: null });
    const talk = await t.ctx.db.query<{ position: string; re: string | null }>("select position, data ->> 're' as re from item_events where type = 'noted' order by position");
    expect(talk[1]!.re).toBe(String(talk[0]!.position));
    // Once the note that began it is taken back, the answer still never leaves the team.
    await retractNote(t.ctx, admin.principal, key, { id: Number(talk[0]!.position) }, 'r2');
    expect((await send('reply', { token, from: 'cy@example.com', text: 'They wrote back.' })).body['event']).toBe('taken');
    expect((await said(key)).at(-1)).toMatchObject({ text: 'They wrote back.', audience: null });
  });

  test('a reply is taken from someone nobody vouched for, a stranger, a person the notice did not tell, or another app', async () => {
    const { t, admin, bob, send, last, said, ask, forms } = await answered();
    const cy = await t.bearer('cy');
    const key = await ask();
    await note(t.ctx, admin.principal, key, 'We start on Monday.', 'n1', { audience: 'public' });
    const token = (await last('bob@example.com')).reply!.token;
    const before = await said(key);
    const reason = async (data: Record<string, unknown>) => (await send('reply', { token, ...data })).body;
    expect(await reason({ vouched: false })).toEqual({ event: 'dropped', reason: 'unvouched' });
    expect(await reason({ from: 'stranger@example.org' })).toEqual({ event: 'dropped', reason: 'stranger' });
    expect(await reason({ from: 'cy@example.com' })).toEqual({ event: 'dropped', reason: 'not-theirs' });
    expect(await reason({ text: '  ' })).toEqual({ event: 'dropped', reason: 'empty' });
    expect((await send('reply', { token }, 'x', forms)).status).toBe(403);
    expect((await t.ctx.db.query("select 1 from users where email = 'stranger@example.org'")).length).toBe(0);
    expect(await said(key)).toEqual(before);

    // One of the team it was passed on to writes on the request themselves, so theirs is taken as theirs.
    expect((await reason({ from: 'admin@example.com', text: 'Noted.' })).event).toBe('taken');
    expect((await said(key)).at(-1)).toMatchObject({ by: admin.principal.userId, audience: 'public' });

    // Someone who only follows it may answer what they were told, until they stop.
    await watch(t.ctx, cy.principal, key, true, 'w1');
    await note(t.ctx, admin.principal, key, 'It is drawn.', 'n2', { audience: 'public' });
    const theirs = (await last('cy@example.com')).reply!.token;
    expect((await send('reply', { token: theirs, from: 'cy@example.com', text: 'I need it too.' })).body['event']).toBe('taken');
    await watch(t.ctx, cy.principal, key, false, 'w2');
    expect((await send('reply', { token: theirs, from: 'cy@example.com' })).status).toBe(410);
    expect((await send('reply', { token: 'made-up' })).status).toBe(410);
    expect((await said(key)).filter((e) => e.by === bob.principal.userId)).toEqual([]);
  });

  test('a note sent to a vendor tells them more than its title, or its answer is lost, reaches the asker, or is taken from anyone else', async () => {
    const { t, admin, bob, send, said, ask, file, notices } = await answered();
    const key = await ask();
    const lee = 'lee@vendor.example';
    const say = (body: Record<string, unknown>, by = admin) => t.json(`/api/v1/items/${key}/notes`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...by.headers }, body: JSON.stringify(body) });
    // Nobody is sent a note who asked for the request, or by one who only asked, or where the asker would read it.
    expect((await say({ text: 'Can you ship on Friday?', sendTo: ['bob@example.com'] })).status).toBe(400);
    expect((await say({ text: 'Can you ship on Friday?', sendTo: [lee], audience: 'public' })).status).toBe(400);
    expect((await say({ text: 'Can you ship on Friday?', sendTo: [lee] }, bob)).status).toBe(403);
    // An agent writes to whoever signs in here, and to nobody else.
    await expect(note(t.ctx, { ...admin.principal, surface: 'mcp' }, key, 'Can you ship on Friday?', 'n0', { sendTo: [lee] })).rejects.toThrow('only a person sends a note');
    expect(notices.filter((n) => n.to.some((p) => p.person === lee))).toEqual([]);

    expect((await say({ text: 'Can you ship on Friday?', sendTo: [lee, 'Lee@vendor.example'] })).status).toBe(200);
    await createWorker(t.ctx).drain();
    const mails = notices.filter((n) => n.to.some((p) => p.person === lee));
    expect(mails).toHaveLength(1);
    const { reply, key: id, ...mail } = mails[0]!;
    expect(mail as Record<string, unknown>).toEqual({ kind: 'vantage.request_note', title: 'A refund page', text: 'Can you ship on Friday?', facts: [{ name: 'From', value: expect.any(String) }], to: [{ person: lee }] });
    expect(JSON.stringify(await t.ctx.db.query('select * from reply_tokens'))).not.toContain(reply!.token);

    // Its token opens the thread to that address alone.
    const token = reply!.token;
    const before = await said(key);
    expect((await send('reply', { token, from: lee, vouched: false })).body['reason']).toBe('unvouched');
    for (const from of ['pat@vendor.example', 'bob@example.com', 'admin@example.com']) expect((await send('reply', { token, from })).body).toEqual({ event: 'dropped', reason: 'not-theirs' });
    expect(await said(key)).toEqual(before);

    expect((await send('reply', { token, from: lee, text: 'Yes, two boxes.', files: [file] }, 'lee-1')).body).toEqual({ event: 'taken', key });
    expect((await send('reply', { token, from: lee, text: 'Yes, two boxes.', files: [file] }, 'lee-1')).status).toBe(202);
    await createWorker(t.ctx).drain();
    expect((await said(key)).slice(before.length).map((e) => [e.type, e.text, e.audience])).toEqual([['noted', 'Yes, two boxes.', null], ['attached', 'receipt.txt', null]]);
    expect((await t.ctx.db.query('select 1 from users where email = $1', [lee])).length).toBe(0);

    // The team reads the thread together, with its file and whom it went to; the asker reads none of it, and no edit shows it to them.
    const talk = (p: typeof bob.principal) => findReadable(t.ctx, p, key).then((f) => notes(t.ctx, f)).then((n) => n.lines.join('\n'));
    const team = await talk(admin.principal);
    for (const words of [`Sent by email to ${lee}`, `${lee} by email`, 'Yes, two boxes.', 'Files: receipt.txt']) expect(team).toContain(words);
    expect(await talk(bob.principal)).toBe('');
    expect((await logOf(t.ctx, await findReadable(t.ctx, bob.principal, key))).files.size).toBe(0);
    const rows = await t.ctx.db.query<{ position: string; re: string | null }>("select position, data ->> 're' as re from item_events where type = 'noted' order by position");
    expect(rows.map((r) => r.re)).toEqual([null, rows[0]!.position]);
    for (const r of rows) expect((await t.json(`/api/v1/items/${key}/notes/${r.position}`, { method: 'PATCH', headers: { 'idempotency-key': crypto.randomUUID(), ...admin.headers }, body: JSON.stringify({ audience: 'public' }) })).status).toBe(400);
    // Whoever sent it hears that an answer came, from whom.
    expect((await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'note'", [admin.principal.userId])).map((n) => n.title)).toEqual([`${lee} answered a note on ${key}: A refund page`]);
    expect(id).toBeTruthy();
  });

  test('a mail of a note that Dispatch refuses looks sent', async () => {
    const { t, admin, ask } = await answered({ refusesMail: true });
    const key = await ask();
    await note(t.ctx, admin.principal, key, 'Can you ship on Friday?', 'n1', { sendTo: ['lee@vendor.example'] });
    await createWorker(t.ctx).drain();
    expect((await notes(t.ctx, await findReadable(t.ctx, admin.principal, key))).lines.join('\n')).toContain('lee@vendor.example (it did not go out)');
    expect((await t.ctx.db.query("select 1 from notifications where user_id = $1 and title like 'Your note on % did not reach lee@vendor.example'", [admin.principal.userId])).length).toBe(1);
  });

  test('mail to a space is filed for nobody, for a stranger, or for someone who may not file there and is told nothing', async () => {
    const { t, admin, bob, slug, setMail, send, last, file, notices, sets } = await answered();
    const address = 'desk+shop@example.com';
    expect((await send('mail', { address })).status).toBe(409);
    expect((await setMail(address, bob)).status).toBe(403);
    expect((await setMail('Desk+Shop@example.com')).body).toMatchObject({ settings: { mail: address } });
    expect(sets).toEqual([[address]]);
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': 'w2', ...admin.headers }, body: JSON.stringify({ name: 'Returns' }) })).status).toBe(201);
    expect((await t.json('/api/v1/workspaces/returns', { method: 'PATCH', headers: admin.headers, body: JSON.stringify({ settings: { mail: address } }) })).status).toBe(409);

    const filed = await send('mail', { address, subject: 'Re: FWD: The till is stuck', text: 'It shows a red light.', files: [file] }, 'm1');
    expect(filed).toMatchObject({ status: 202, body: { event: 'taken', key: 'SHOP-1' } });
    expect((await send('mail', { address, subject: 'The till is stuck', files: [file] }, 'm1')).body).toEqual(filed.body);
    await createWorker(t.ctx).drain();
    const f = await findItem(t.ctx, admin.principal, 'SHOP-1');
    expect(f.item).toMatchObject({ title: 'The till is stuck', askerId: bob.principal.userId, state: 'new' });
    expect((await cardOf(t.ctx, admin.principal, f)).filing?.how).toBe('by mail');
    expect(await t.ctx.db.query('select name from item_files')).toEqual([{ name: 'receipt.txt' }]);
    expect((await send('mail', { address, from: 'stranger@example.org' })).body).toEqual({ event: 'dropped', reason: 'stranger' });

    // Someone who never opened the hub files as themselves once the catalog lists them, by whichever address they write from; one who left it, or shares an address, does not.
    expect((await t.json(`/api/v1/workspaces/${slug}/connectors`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'client-catalog' }) })).status).toBe(201);
    const { id: ws } = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!;
    const person = (id: string, name: string, email: string, emails: string[] = []) => ({ id, type: 'person', name, facts: { email, emails } });
    const listed = async (at: string, entities: ReturnType<typeof person>[]) => ingestBatch(t.ctx, { source: (await connectorIn(t.ctx.db, ws, 'catalog'))!, batch: { source: 'catalog', observed: at, entities, relations: [] }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
    await setScopeSetting(t.ctx.db, admin.principal.orgId, { source: 'catalog', catalog: CatalogSettingSchema.parse({ connector: `${slug}/catalog`, people: { kind: 'person' } }), profile: [] });
    const gone = person('p-eli', 'Eli Park', 'eli@example.com');
    await listed('2026-12-01T10:00:00Z', [gone]);
    await listed('2026-12-01T11:00:00Z', [person('p-dee', 'Dee Lane', 'dee@example.com', ['d.lane@example.com']), person('p-till', 'Till one', 'till1@example.com', ['till@example.com']), person('p-till2', 'Till two', 'till2@example.com', ['till@example.com'])]);
    for (const from of ['eli@example.com', 'till@example.com']) expect((await send('mail', { address, from })).body).toEqual({ event: 'dropped', reason: 'stranger' });
    for (const [n, from] of ['D.Lane@example.com', 'dee@example.com'].entries()) expect((await send('mail', { address, from, subject: 'My badge' })).body).toEqual({ event: 'taken', key: `SHOP-${n + 2}` });
    const dee = await t.ctx.db.query<{ id: string; name: string }>("select id, display_name as name from users where email in ('dee@example.com', 'd.lane@example.com')");
    expect(dee.map((x) => x.name)).toEqual(['Dee Lane']);
    for (const key of ['SHOP-2', 'SHOP-3']) expect((await findItem(t.ctx, admin.principal, key)).item.askerId).toBe(dee[0]!.id);

    // With the door closed to the organization, Bob is told whom to ask, by mail whatever he picked, once for one mail.
    await t.ctx.db.query("delete from filers where subject_kind = 'org'");
    await t.ctx.db.query(`update users set notify = '{"request": "off"}' where email = 'bob@example.com'`);
    const count = notices.length;
    for (const _ of [1, 2]) expect((await send('mail', { address, subject: 'Another' }, 'm2')).body).toEqual({ event: 'dropped', reason: 'may-not-file' });
    expect((await last('bob@example.com')).text).toContain('Ask its owner, admin, to add you');
    expect(notices.length).toBe(count + 1);
    expect((await t.ctx.db.query("select 1 from items where key like 'SHOP-%'")).length).toBe(3);

    expect((await t.json(`/api/v1/workspaces/${slug}`, { method: 'PATCH', headers: admin.headers, body: JSON.stringify({ settings: { mail: null } }) })).body['settings']).not.toHaveProperty('mail');
    expect(sets.at(-1)).toEqual([]);
  });

  test('mail on the thread of a request files a second one, lets its sender read the request, or lands where its owner is not told', async () => {
    const { t, admin, bob, setMail, send, last, said, file } = await answered();
    const address = 'desk+shop@example.com';
    await setMail(address);
    const cy = await t.bearer('cy');
    await t.ctx.db.query("delete from filers where subject_kind = 'org'");
    await t.ctx.db.query("insert into filers (id, org_id, workspace_id, subject_kind, subject_id) select 'f-bob', org_id, id, 'user', $1 from workspaces where name = 'Shop'", [bob.principal.userId]);
    const thread = (id: string, answers: string[], text?: string) => ({ address, subject: 'Re: The till is stuck', thread: { id, answers, ...(text ? { text } : {}) } });
    expect((await send('mail', { ...thread('<1@x>', []), text: 'It shows a red light.' }, 'm1')).body).toEqual({ event: 'taken', key: 'SHOP-1' });

    // The asker answers their own mail, sent twice, with a picture it quotes.
    const old = { ...file, name: 'old.txt', quoted: true };
    for (const _ of [1, 2]) expect((await send('mail', { ...thread('<2@x>', ['<9@x>', '<1@x>'], 'It is green now.'), text: 'It is green now. > It shows a red light.', files: [file, old] }, 'm2')).body).toEqual({ event: 'taken', key: 'SHOP-1' });
    // Someone they copied, who may neither file here nor read it, answers that answer.
    expect((await send('mail', { ...thread('<3@x>', ['<2@x>'], 'Mine is red.'), from: 'cy@example.com' }, 'm3')).body).toEqual({ event: 'taken', key: 'SHOP-1' });
    await createWorker(t.ctx).drain();
    expect((await said('SHOP-1')).filter((e) => e.type !== 'moved')).toEqual([
      { type: 'noted', by: bob.principal.userId, text: 'It is green now.', audience: 'public' },
      { type: 'noted', by: cy.principal.userId, text: 'Mine is red.', audience: 'public' },
      { type: 'attached', by: bob.principal.userId, text: 'receipt.txt', audience: 'public' },
    ]);
    expect((await last('admin@example.com')).text).toContain('Mine is red.');
    expect((await last('bob@example.com')).text).toContain('Mine is red.');
    await expect(findReadable(t.ctx, cy.principal, 'SHOP-1')).rejects.toThrow();
    expect((await t.ctx.db.query('select 1 from items')).length).toBe(1);

    // Closed as a duplicate, its thread goes on where the work is.
    await put(t.ctx, bob.principal, { kind: 'ASK', title: 'The till is stuck again' }, 'r2');
    await link(t.ctx, admin.principal, 'SHOP-1', { rel: 'duplicates', target: 'SHOP-2' }, 'd1');
    await move(t.ctx, admin.principal, 'SHOP-1', { to: 'duplicate' }, 'd2');
    expect((await send('mail', { ...thread('<4@x>', ['<1@x>'], 'Any news?') }, 'm4')).body).toEqual({ event: 'taken', key: 'SHOP-2' });
    // A mail that answers one the hub never held files, as any does.
    expect((await send('mail', { ...thread('<5@x>', ['<8@x>']), text: 'New.' }, 'm5')).body).toEqual({ event: 'taken', key: 'SHOP-3' });
  });

  test('an address Dispatch does not take is kept in the settings', async () => {
    const { t, setMail } = await answered({ refuses: 'desk+shop@example.com is held by returns' });
    const refused = await setMail('desk+shop@example.com');
    expect(refused.status).toBe(409);
    expect(refused.body['error']).toContain('is held by returns');
    expect((await t.ctx.db.query("select 1 from workspaces where settings ? 'mail'")).length).toBe(0);
  });
});

describe('a forge push', () => {
  test('runs each git connector that reads the repository on the branch pushed, and data with no repository is refused', async () => {
    const t = await forwarder();
    const fwd = await t.connector('fwd', { roles: [TEST_MODULE_ROLE] });
    const send = (id: string, data: unknown) => t.json('/api/v1/events', { method: 'POST', headers: { ...fwd, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: 'app:fwd', type: 'vantage.forge.pushed', data }) });
    const runs = async () => (await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'connector-run'"))[0]!.n;
    expect((await send('e1', { repository: 'github.com/shop/web', branch: 'feature' })).body).toMatchObject({ event: 'heard', connectors: 0 });
    expect(await runs()).toBe(0);
    const pushed = await send('e2', { repository: 'github.com/shop/web', branch: 'main' });
    expect(pushed.status).toBe(202);
    expect(pushed.body).toMatchObject({ event: 'heard', connectors: 1 });
    expect(await runs()).toBe(1);
    expect((await send('e3', { branch: 'main' })).status).toBe(400);
  });
});

describe('things the catalog keeps that changed', () => {
  test('are heard whatever their keys hold, and a name with no key is refused', async () => {
    const t = await forwarder();
    const fwd = await t.connector('fwd', { roles: [TEST_MODULE_ROLE] });
    const send = (id: string, entities: string[]) => t.json('/api/v1/events', { method: 'POST', headers: { ...fwd, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id, source: 'app:fwd', type: 'orrery.entities.changed', data: { entities } }) });
    const heard = await send('e1', ['workload/pricing-service', 'repository/shop/gift cards/gift cards']);
    expect(heard.status).toBe(202);
    expect(heard.body).toMatchObject({ event: 'heard' });
    expect((await send('e2', ['workload/'])).status).toBe(400);
  });
});

describe('the envelope', () => {
  test('extension attributes are lower-case letters and digits, and data is JSON', () => {
    const base = { specversion: '1.0', id: 'x', source: 'app:forms-client', type: 't' };
    expect(parseCloudEvent({ ...base, actor: 'person:u1' })).toMatchObject({ actor: 'person:u1' });
    expect(() => parseCloudEvent({ ...base, Actor: 'x' })).toThrow('the extension Actor');
    expect(() => parseCloudEvent({ ...base, datacontenttype: 'text/xml' })).toThrow('must be JSON');
    expect(() => parseCloudEvent({ ...base, time: 'yesterday' })).toThrow('time');
  });
});
