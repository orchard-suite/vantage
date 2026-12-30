/** The event door files a request from one CloudEvent, after checking its sender (VAN-3029, Orchard decision 1008 point 4). */
import { describe, expect, test } from 'bun:test';
import { TEST_MODULE_ROLE, world } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { findItem } from '../tracking/access.ts';
import { cardOf } from '../tracking/read.ts';
import { parseCloudEvent } from './envelope.ts';
import { gitConnector, type Connector } from '@vantage/connectors';

const ASKS = `title: Shop requests
kind: { prefix: ASK, name: Shop requests, base: request, labels: [{ name: offering, type: text }, { name: way, type: choice, choices: [ask_us, talk_to_us] }] }
views: []
`;
const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** The admin's space with the ASK and SW kinds, the Shop scope, Bob, and the Forms app registered to file ASK. */
const formsApp = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: admin.headers })).body['workspaces'] as { slug: string }[])[0]!;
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
  const filed = async () => (await t.ctx.db.query<{ n: number }>("select count(*)::int as n from items where key like 'ADMI-%'"))[0]!.n;
  return { t, admin, bob, forms, send, event, filed };
}

describe('the event door', () => {
  test('a registered app files a request for a person of the hub, once per event, with the labels its kind declares', async () => {
    const { t, admin, bob, forms, send, event, filed } = await seeded();
    const first = await send(forms, event());
    expect(first.status).toBe(201);
    expect(first.body['key']).toBe('ADMI-1');
    const f = await findItem(t.ctx, admin.principal, 'ADMI-1');
    expect(f.item).toMatchObject({ title: 'A refund page for card payments', state: 'new', scope: 'shop', askerId: bob.principal.userId });
    const again = await send(forms, event());
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: 'repeat', key: 'ADMI-1' });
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
    expect([await how('ADMI-1'), await how('ADMI-3')]).toEqual(['through Forms', 'by mail']);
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
    // An asker who is not a person of the hub, a scope that is not in the tree, or an event that is not CloudEvents 1.0.
    expect((await send(forms, event({ id: 'e1' }, { asker: 'nobody@example.com' }))).status).toBe(422);
    expect((await send(forms, event({ id: 'e2' }, { scope: 'nowhere' }))).status).toBe(400);
    const old = await send(forms, event({ id: 'e3', specversion: '0.3' }));
    expect(old.status).toBe(400);
    expect(old.body['error']).toContain('not a CloudEvents 1.0 event');
    expect((await send(forms, event({ id: 'e4', type: 'vantage.item.moved' }))).status).toBe(400);
    expect(await filed()).toBe(0);
  });
});

/** A forwarder app and a git connector that reads shop/web on main from the hub. */
const forwarder = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: admin.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config: { repositories: ['shop/web'], branch: 'main' }, clientId: 'c-git' }) })).status).toBe(201);
  await t.ctx.db.query('update sources set every_minutes = 60, enabled = true');
  expect((await t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'fwd', name: 'Forwarder', workspace: ws.slug, kinds: [] }) })).status).toBe(200);
  return {};
}, { connectors: [gitConnector as Connector] });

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
